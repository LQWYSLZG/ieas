"""Independent small enumeration and status-adapter regression tests for the serial MILP."""
import itertools
import math
from pathlib import Path

import pulp
import pytest

from app.optimization import study_solver as study


@pytest.fixture
def case():
    return {
        "tasks": [
            {"id": name, "seconds": seconds, "origin": origin, "eligible": domain}
            for name, seconds, origin, domain in [
                ("bolt", 6, 0, [0]), ("clamp", 4, 0, [0, 1, 2]),
                ("brush", 2, 1, [0, 1, 2]), ("rinse", 3, 2, [0, 1, 2]),
                ("pack", 3, 2, [2]),
            ]
        ],
        "stations": [
            {"id": str(s), "min": 1, "max": maximum, "availability": 1}
            for s, maximum in enumerate((2, 1, 1))
        ],
        "precedences": [("bolt", "brush"), ("clamp", "rinse"),
                        ("brush", "pack"), ("rinse", "pack")],
        "takt": 10, "util": 0.8, "cap": 4, "machine_weight": 0.0000001,
    }


def test_exhaustive_equivalence_cuts_and_relaxations(case):
    tasks = case["tasks"]
    n = len(tasks)
    covers = study.generate_covers(case)
    assert len(covers) == len(set(covers)) == 4
    f = {t["id"]: t["seconds"] for t in tasks}
    for station, names in covers:
        assert sum(f[name] for name in names) > 8 * case["stations"][station]["max"]
    feasible = []
    for values in itertools.product(*(t["eligible"] for t in tasks)):
        assign = dict(zip(f, values))
        compact = all(assign[i] <= assign[j] for i, j in case["precedences"])
        prefix = all((assign[j] <= k) <= (assign[i] <= k)
                     for i, j in case["precedences"] for k in (0, 1))
        assert compact == prefix
        if not compact or len(set(values)) != 3:
            continue
        loads = [sum(f[name] for name in f if assign[name] == s) for s in range(3)]
        m = [math.ceil(work / 8) for work in loads]
        if any(m[s] > case["stations"][s]["max"] for s in range(3)) or sum(m) > 4:
            continue
        assert all(any(assign[name] != s for name in names) for s, names in covers)
        moves = sum(assign[t["id"]] != t["origin"] for t in tasks)
        feasible.append(((n + 1) * sum(m) + moves, sum(m), moves))

    optimum = min(feasible)
    assert optimum == (19, 3, 1)
    lower = []
    for variant in "ABCD":
        result = study.solve(case, variant)
        assert result["status"] == "optimal"
        assert result["best_bound"] == result["objective"]
        assert (result["objective"], result["machine_total"], result["moves"]) == optimum
        assert result["primary_cost"] == pytest.approx(3 * case["machine_weight"])
        assert study.verify_solution(case, result["assignment"], result["machines"])
        lp = study.solve(case, variant, relaxation=True)
        assert lp["status"] == "lp_optimal"
        assert lp["best_bound"] <= result["objective"] + 1e-6
        assert not lp["assignment"] and not lp["machines"]
        lower.append(lp["best_bound"])
    assert lower == sorted(lower)
    assert lower[-1] == pytest.approx(18.5)


def test_forced_move_outside_original_domain(case):
    case["tasks"][1]["eligible"] = [1]
    result = study.solve(case)
    assert result["moves"] == 1
    assert result["assignment"]["clamp"] == 1


def test_tight_cap_and_invalid_hint(case):
    result = study.solve(case, "D", warm_start={"assignment": {}, "machines": [0, 1, 1]})
    assert result["warm_start_valid"] is False and result["status"] == "optimal"
    case["cap"] = 2
    result = study.solve(case, "D")
    assert result["status"] == "infeasible" and result["warm_start_valid"] is False
    assert result["objective"] is None and not result["assignment"]


@pytest.mark.parametrize("field,value", [("util", 0), ("takt", float("nan")),
                                         ("machine_weight", 1e308), ("cap", -1)])
def test_invalid_numeric_settings(case, field, value):
    case[field] = value
    with pytest.raises(ValueError):
        study.solve(case)


def test_tiny_capacity_is_not_covered_by_absolute_tolerance(case):
    case["takt"] = 1e-12
    for t in case["tasks"]:
        t["seconds"] = 2e-12
    assignment = {t["id"]: t["origin"] for t in case["tasks"]}
    assert not study.verify_solution(case, assignment, [2, 1, 1])


@pytest.mark.parametrize("arc", [("bolt", "missing"), ("pack", "bolt")])
def test_unknown_or_cyclic_precedence(case, arc):
    case["precedences"].append(arc)
    with pytest.raises(ValueError, match="Unknown|cycle"):
        study.solve(case)


@pytest.mark.parametrize(
    ("solution_code", "defect", "bound", "expected"),
    [
        (pulp.LpSolutionIntegerFeasible, None, 18.500, "feasible_timeout"),
        (pulp.LpSolutionIntegerFeasible, None, None, "feasible_timeout"),
        (pulp.LpSolutionIntegerFeasible, "fractional", None, "no_feasible_timeout"),
        (pulp.LpSolutionIntegerFeasible, "missing", None, "no_feasible_timeout"),
        (pulp.LpSolutionIntegerFeasible, "violates_cap", None, "no_feasible_timeout"),
        (pulp.LpSolutionNoSolutionFound, None, 18.500, "no_feasible_timeout"),
    ],
)
def test_timeout_summaries_verify_all_values(case, monkeypatch, solution_code, defect, bound, expected):
    """Inject CBC's actual timeout summary pattern without depending on machine speed."""
    def stopped(problem, solver):
        problem.status = pulp.LpStatusOptimal  # PuLP can set this on timed-out MIPs.
        problem.sol_status = solution_code
        for v in problem.variables():
            fields = v.name.split("_")
            if fields[0] == "m":
                v.varValue = 1
            elif fields[0] == "x":
                i, s = map(int, fields[1:])
                v.varValue = int([0, 1, 1, 2, 2][i] == s)
        vars_by_name = problem.variablesDict()
        if defect:
            vars_by_name["m_2"].varValue = {"fractional": 1.3, "missing": None, "violates_cap": 3}[defect]
        contents = "Result - Stopped on time limit\n"
        if bound:
            contents += f"Lower bound: {bound:.3f}\n"
        Path(solver.optionsDict["logPath"]).write_text(contents)

    monkeypatch.setattr(pulp.LpProblem, "solve", stopped)
    result = study.solve(case)
    assert result["status"] == expected
    if expected == "no_feasible_timeout":
        assert not result["machines"] and not result["assignment"]
        assert result["gap_pct"] is None and result["objective"] is None
    elif bound:
        assert 0 < result["gap_pct"] < 3
        assert result["best_bound"] <= bound
    else:
        assert result["gap_pct"] is None and result["best_bound"] is None

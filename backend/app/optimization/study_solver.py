"""CBC formulations for fixed-server, serial-line task balancing.

The adapter owns physical layout and fixed-pool checks. This module also works
standalone on the documented synthetic instance format used by the experiments.
"""
from __future__ import annotations

import heapq
import math
import re
from decimal import Decimal
from itertools import combinations
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import pulp


def _positive(value):
    try:
        return type(value) in (int, float) and math.isfinite(value) and value > 0
    except OverflowError:
        return False


def _integer(value):
    return type(value) is int


def topological_order(instance):
    """Stable Kahn order; unrelated tasks prefer their original input position."""
    ids = [task["id"] for task in instance["tasks"]]
    rank = {name: i for i, name in enumerate(ids)}
    if len(rank) != len(ids):
        raise ValueError("Each real task needs a unique ID.")
    children = {name: [] for name in ids}
    degree = dict.fromkeys(ids, 0)
    for pred, succ in instance["precedences"]:
        if pred not in rank or succ not in rank:
            raise ValueError(f"Unknown task in precedence {pred!r} -> {succ!r}.")
        children[pred].append(succ)
        degree[succ] += 1
    queue = [rank[name] for name in ids if not degree[name]]
    heapq.heapify(queue)
    order = []
    while queue:
        task_id = ids[heapq.heappop(queue)]
        order.append(task_id)
        for successor in children[task_id]:
            degree[successor] -= 1
            if degree[successor] == 0:
                heapq.heappush(queue, rank[successor])
    if len(order) != len(ids):
        raise ValueError("Task precedence contains a cycle. Review the conflicting rules.")
    return tuple(order)


def _validate(instance):
    stations = instance["stations"]
    tasks = instance["tasks"]
    if not stations or len(tasks) < len(stations):
        raise ValueError("Each existing station needs at least one real task.")
    if len({s["id"] for s in stations}) != len(stations):
        raise ValueError("Station identifiers must be unique.")
    if not _positive(instance["takt"]) or not _positive(instance["util"]) or instance["util"] > 1:
        raise ValueError("Enter a positive takt and a utilization ceiling in (0, 1].")
    if not _positive(instance.get("machine_weight", 1)):
        raise ValueError("Machine cost weight must be positive.")
    cap = instance.get("cap")
    if cap is not None and (not _integer(cap) or cap <= 0):
        raise ValueError("An explicit machine cap must be a positive integer.")
    for s in stations:
        if not _positive(s["availability"]) or s["availability"] > 1:
            raise ValueError("Station availability must be in (0, 1].")
        if not all(_integer(s[k]) for k in ("min", "max")) or not 1 <= s["min"] <= s["max"]:
            raise ValueError(f"Invalid server bounds at {s['id']}.")
    def station_index(idx):
        return _integer(idx) and 0 <= idx < len(stations)
    for t in tasks:
        if not isinstance(t["id"], str) or not t["id"] or not _positive(t["seconds"]):
            raise ValueError("Each task needs an ID and positive finite work content.")
        domain = t["eligible"]
        if not station_index(t["origin"]) or not domain or not all(map(station_index, domain)):
            raise ValueError(f"Unknown original station or invalid eligible stations for {t['id']}.")
        if len(set(domain)) != len(domain):
            raise ValueError(f"Duplicate eligible station for {t['id']}.")
    try:
        max_cost = instance.get("machine_weight", 1) * sum(s["max"] for s in stations)
        work = math.fsum(t["seconds"] for t in tasks)
        valid_scale = _positive(max_cost) and all(
            _positive(capacity) and _positive(capacity * station["max"]) and
            _positive(work / capacity)
            for capacity, station in zip(_limits(instance), stations)
        )
    except OverflowError:
        valid_scale = False
    if not valid_scale:
        raise ValueError("Work content, weights or machine capacities exceed finite solver arithmetic.")
    return topological_order(instance)


def _limits(instance):
    return [instance["util"] * instance["takt"] * s["availability"] for s in instance["stations"]]


def _slack(capacity):
    return 1e-8 * abs(capacity)


def verify_solution(instance, assignment, machines):
    """Independently check discrete values and the original physical constraints."""
    tasks, stations = instance["tasks"], instance["stations"]
    if not isinstance(assignment, dict) or set(assignment) != {t["id"] for t in tasks}:
        return False
    if not isinstance(machines, (list, tuple)) or len(machines) != len(stations):
        return False
    if any(not _integer(m) or not s["min"] <= m <= s["max"] for m, s in zip(machines, stations)):
        return False
    if instance.get("cap") is not None and sum(machines) > instance["cap"]:
        return False
    groups = [[] for _ in stations]
    for task in tasks:
        dest = assignment[task["id"]]
        if not _integer(dest) or dest not in task["eligible"]:
            return False
        groups[dest].append(task["seconds"])
    for work, limit, m in zip(groups, _limits(instance), machines):
        if not work or math.fsum(work) > limit * m + _slack(limit * m):
            return False
    return all(assignment[pred] <= assignment[succ] for pred, succ in instance["precedences"])


def generate_covers(instance):
    """Bound deterministic enumeration for optional study variants C and D."""
    cuts = []
    inspected = 0
    for s, limit in enumerate(_limits(instance)):
        candidates = [task for task in instance["tasks"] if s in task["eligible"]]
        max_work = limit * instance["stations"][s]["max"]
        for size in (2, 3):
            for group in combinations(candidates, size):
                inspected += 1
                if math.fsum(t["seconds"] for t in group) > max_work + _slack(max_work):
                    cuts.append((s, tuple(t["id"] for t in group)))
                if len(cuts) >= 500 or inspected >= 20000:
                    return cuts
    return cuts


def _machine_counts(instance, loads):
    result = []
    for s, cap, load in zip(instance["stations"], _limits(instance), loads):
        result.append(max(s["min"], math.ceil((load - _slack(load)) / cap)))
    return result


def _warm_candidate(instance, order):
    """Try the original assignment and a precedence-aware, nonempty greedy pack."""
    tasks = {t["id"]: t for t in instance["tasks"]}
    capacities = _limits(instance)
    by_station = instance["stations"]
    candidates = []
    def consider(assignment):
        if len(assignment) != len(tasks):
            return
        loads = [0.0] * len(by_station)
        for name, dest in assignment.items():
            loads[dest] += tasks[name]["seconds"]
        machines = _machine_counts(instance, loads)
        if verify_solution(instance, assignment, machines):
            moves = sum(dest != tasks[name]["origin"] for name, dest in assignment.items())
            candidates.append((sum(machines), moves, assignment, machines))

    consider({t["id"]: t["origin"] for t in tasks.values()})
    predecessors = {name: [] for name in tasks}
    for pred, succ in instance["precedences"]:
        predecessors[succ].append(pred)
    assignment = {}
    occupied = set()
    loads = [0.0] * len(by_station)
    for index, name in enumerate(order):
        task = tasks[name]
        lower = max((assignment[pred] for pred in predecessors[name]), default=0)
        remaining = len(tasks) - index - 1
        options = []
        for dest in task["eligible"]:
            if dest < lower or len(by_station) - len(occupied | {dest}) > remaining:
                continue
            new_load = loads[dest] + task["seconds"]
            capacity = capacities[dest]
            needed = max(by_station[dest]["min"], math.ceil((new_load - _slack(new_load)) / capacity))
            if needed > by_station[dest]["max"]:
                continue
            current = max(by_station[dest]["min"], math.ceil((loads[dest] - _slack(loads[dest])) / capacity))
            options.append((needed - current, dest != task["origin"], dest))
        if not options:
            break
        dest = min(options)[2]
        assignment[name] = dest
        occupied.add(dest)
        loads[dest] += task["seconds"]
    consider(assignment)
    if candidates:
        _, _, choices, machines = min(candidates, key=lambda c: c[:2])
        return {"assignment": choices, "machines": machines}
    return None


def _build(instance, variant, relaxation):
    tasks, stations = instance["tasks"], instance["stations"]
    problem = pulp.LpProblem("SerialLine", pulp.LpMinimize)
    x = {(t["id"], s): pulp.LpVariable(f"x_{i}_{s}", 0, 1,
                                       cat="Continuous" if relaxation else "Binary")
         for i, t in enumerate(tasks) for s in t["eligible"]}
    machines = [pulp.LpVariable(f"m_{s}", st["min"], st["max"],
                                cat="Continuous" if relaxation else "Integer")
                for s, st in enumerate(stations)]
    # The displaced-task expression has no constant offset in CBC's MPS file.
    moved = pulp.lpSum(x[t["id"], s] for t in tasks for s in t["eligible"] if s != t["origin"])
    problem += (len(tasks) + 1) * pulp.lpSum(machines) + moved
    for task in tasks:
        problem += pulp.lpSum(x[task["id"], s] for s in task["eligible"]) == 1
    for s, cap in enumerate(_limits(instance)):
        terms = [(t["seconds"], x[t["id"], s]) for t in tasks if (t["id"], s) in x]
        problem += pulp.lpSum(var for _, var in terms) >= 1
        problem += pulp.lpSum(seconds * var for seconds, var in terms) <= cap * machines[s]
    if instance.get("cap") is not None:
        problem += pulp.lpSum(machines) <= instance["cap"]
    domains = {t["id"]: t["eligible"] for t in tasks}
    for pred, succ in instance["precedences"]:
        if variant == "A":
            problem += (pulp.lpSum(s * x[pred, s] for s in domains[pred])
                        <= pulp.lpSum(s * x[succ, s] for s in domains[succ]))
        else:
            for k in range(len(stations) - 1):
                problem += (pulp.lpSum(x[succ, s] for s in domains[succ] if s <= k)
                            <= pulp.lpSum(x[pred, s] for s in domains[pred] if s <= k))
    covers = generate_covers(instance) if variant in ("C", "D") else []
    for s, ids in covers:
        problem += pulp.lpSum(x[name, s] for name in ids) <= len(ids) - 1
    return problem, x, machines, len(covers)


def _int_value(variable):
    value = variable.value()
    if value is None or not math.isfinite(value) or abs(value - round(value)) > 1e-5:
        raise ValueError("Missing or fractional integer variable.")
    return round(value)


def _extract(instance, x, machines):
    assignment = {}
    for (name, s), variable in x.items():
        value = _int_value(variable)
        if value not in (0, 1) or (value and name in assignment):
            raise ValueError("Invalid task assignment.")
        if value:
            assignment[name] = s
    counts = [_int_value(variable) for variable in machines]
    if not verify_solution(instance, assignment, counts):
        raise ValueError("Incumbent fails independent verification.")
    return assignment, counts


def _reported_lower_bound(log):
    # The final CBC summary rounds its dual bound. Back off half one
    # unit in the last printed place to retain a conservative lower bound.
    match = re.search(r"^Lower bound:\s+([-+\d.eE]+)", log, re.M)
    if match:
        printed = Decimal(match[1])
        safe = float(printed - Decimal(1).scaleb(printed.as_tuple().exponent) / 2)
        if math.isfinite(safe):
            return safe
    return None


def solve(instance, variant="B", time_limit_s=30, *, relaxation=False, warm_start=None):
    """Solve one variant. Bounds are in the same scalar score units as objective."""
    started = perf_counter()
    if variant not in ("A", "B", "C", "D") or not _positive(time_limit_s):
        raise ValueError("Select study variant A-D and a positive finite time limit.")
    order = _validate(instance)
    problem, x, machines, n_cuts = _build(instance, variant, relaxation)
    seed_valid = None
    if variant == "D" and not relaxation:
        candidate = _warm_candidate(instance, order) if warm_start is None else warm_start
        seed_valid = isinstance(candidate, dict) and verify_solution(
            instance, candidate.get("assignment"), candidate.get("machines"))
        if seed_valid:
            for (name, s), variable in x.items():
                variable.setInitialValue(int(candidate["assignment"][name] == s))
            for dest, variable in enumerate(machines):
                variable.setInitialValue(candidate["machines"][dest])
    result = dict(status="no_feasible_timeout", assignment={}, machines=[], objective=None,
                  best_bound=None, gap_pct=None, nodes=None, cuts_added=n_cuts,
                  warm_start_valid=seed_valid, variables=len(problem.variables()),
                  constraints=len(problem.constraints), moves=None, machine_total=None,
                  primary_cost=None, termination=None, warm_start_accepted=None,
                  warm_start_objective=None)
    if seed_valid:
        changes = sum(candidate["assignment"][t["id"]] != t["origin"] for t in instance["tasks"])
        result["warm_start_objective"] = (len(order) + 1) * sum(candidate["machines"]) + changes
    with TemporaryDirectory(prefix="forgeyi_cbc_") as temp:
        log_path = Path(temp) / "cbc.log"
        solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=time_limit_s, threads=1,
                                   options=["randomSeed 1", "randomCbcSeed 1"],
                                   warmStart=bool(seed_valid), logPath=str(log_path))
        solver.tmpDir = temp
        problem.solve(solver)
        log = log_path.read_text(errors="replace")
    result["runtime_s"] = perf_counter() - started
    if seed_valid:
        result["warm_start_accepted"] = "MIPStart provided solution with cost" in log
    nodes = re.search(r"^Enumerated nodes:\s+(\d+)", log, re.M)
    if nodes:
        result["nodes"] = int(nodes[1])
    terminal = re.search(r"^Result - (.+)$", log, re.M)
    result["termination"] = terminal[1].strip() if terminal else pulp.LpStatus[problem.status]
    if problem.status == pulp.LpStatusInfeasible or "proven infeasible" in log.lower():
        result["status"] = "infeasible"
        return result
    if relaxation:
        if problem.sol_status == pulp.LpSolutionOptimal and re.search(r"^Optimal (?:objective|[-])", log, re.M):
            value = pulp.value(problem.objective)
            if value is not None and math.isfinite(value):
                result.update(status="lp_optimal", objective=value, best_bound=value)
        return result
    result["best_bound"] = _reported_lower_bound(log)
    # CBC can return LP-relaxation values as a .sol even without a MIP incumbent.
    if problem.sol_status not in (pulp.LpSolutionOptimal, pulp.LpSolutionIntegerFeasible):
        return result
    try:
        assignment, counts = _extract(instance, x, machines)
    except ValueError as exc:
        result["termination"] = str(exc)
        return result
    moves = sum(assignment[t["id"]] != t["origin"] for t in instance["tasks"])
    total = sum(counts)
    score = (len(order) + 1) * total + moves
    result.update(assignment=assignment, machines=counts, moves=moves, machine_total=total,
                  objective=score, primary_cost=total * instance.get("machine_weight", 1))
    if (problem.sol_status == pulp.LpSolutionOptimal and terminal
            and terminal[1].strip() == "Optimal solution found"):
        result.update(status="optimal", gap_pct=0.0, best_bound=score)
    else:
        result["status"] = "feasible_timeout"
        safe_bound = result["best_bound"]
        if safe_bound is not None and safe_bound < score:
            result["gap_pct"] = 100 * (score - safe_bound) / score
        else:
            # A rounded, apparently closed bound is insufficient evidence
            # for reporting either a positive gap or a proof of optimality.
            result["best_bound"] = None
    return result

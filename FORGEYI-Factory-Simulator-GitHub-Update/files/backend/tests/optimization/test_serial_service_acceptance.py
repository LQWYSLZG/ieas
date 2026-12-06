"""Exercise the public factory API, its independent verification gate and its review contract."""

from collections import Counter
from copy import deepcopy
import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.optimization import serial_line, study_solver
from app.optimization.service import run_optimize
from app.routers.simulator import OptimizeConstraints
from app.simulation.engine import _resolve_operator_capacity
from app.simulation.models import Layout, SimulationConfig

SAMPLES = Path(__file__).resolve().parents[3] / "docs" / "optimization-study" / "samples"
PREFIX = "/api/v1/operations-assistant/simulator"
CONFIG = {"duration_seconds": 3600, "warmup_seconds": 600, "seed": 42,
          "target_throughput": 60, "takt_time": 60, "operator_count": 4}
ORDER = ["fill 0", "fill 1", "fill 2", "pack 0"]
RULES = [{"before": a, "after": b} for a, b in zip(ORDER, ORDER[1:])]


def sample(name="serial"):
    return json.loads((SAMPLES / f"{name}-canning.json").read_text())


def request(layout=None, **constraints):
    return {"layout": sample() if layout is None else layout, "config": CONFIG.copy(),
            "constraints": {"precedence": deepcopy(RULES), **constraints}}


def post(payload, endpoint="optimize"):
    with TestClient(app) as client:
        res = client.post(f"{PREFIX}/{endpoint}", json=payload)
    assert res.status_code == 200, res.text
    return res.json()


def ops(layout):
    return Counter(json.dumps(op, sort_keys=True) for station in layout["stations"]
                   for op in station["operations"])


def test_real_route_balances_conserves_and_preserves_review_only():
    # Three locked operations leave just Seal eligible to move.
    locks = [{"operation": k, "station_id": k.split()[0]} for k in ORDER if k != "fill 2"]
    payload = request(machine_cap=2, locks=locks, operation_eligibility={"fill 2": ["pack"]})
    payload["layout"]["floor_plan"] = {"filename": "synthetic.png", "data_url": None}
    original = Layout.model_validate(payload["layout"])
    frozen = original.model_dump(mode="json")
    result = run_optimize(original, OptimizeConstraints.model_validate(payload["constraints"]),
                          SimulationConfig.model_validate(payload["config"]))
    assert original.model_dump(mode="json") == frozen
    assert result.status == "optimal"
    response = post(payload)
    assert response["status"] == "optimal" and response["optimality_gap_pct"] == 0
    assert post(payload) == response
    assert response["before_metrics"]["throughput"] == response["after_metrics"]["throughput"] == 60
    proposal = response["proposed_layout"]
    assert [s["num_machines"] for s in proposal["stations"]] == [1, 1]
    assert [[o["name"] for o in s["operations"]] for s in proposal["stations"]] == [
        ["Dose", "Fill"], ["Seal", "Pack"]]
    assert ops(proposal) == ops(frozen)
    assert [c["delta"] for c in response["change_list"] if c["kind"] == "operator_delta"] == [-4]
    for key in frozen.keys() - {"stations", "applied_operator_count"}:
        assert proposal[key] == frozen[key]
    for current, candidate in zip(frozen["stations"], proposal["stations"]):
        assert current.keys() == candidate.keys()
        for key in current.keys() - {"num_machines", "operations"}:
            assert current[key] == candidate[key]
        assert sum(op["cycle_time"] for op in candidate["operations"]) <= 0.85 * 60 * candidate["num_machines"]


@pytest.mark.parametrize(("change", "status"), [
    ({"machine_cap": 1}, "infeasible"),
    ({"per_station_machine_limit": 0}, "infeasible"),
    ({"locks": [{"operation": "fill 2", "station_id": "outside"}]}, "validation_failed"),
    ({"locks": [{"operation": "fill 2", "station_id": s} for s in ["fill", "pack"]]}, "validation_failed"),
    ({"precedence": [{"before": "no such task", "after": "pack 0"}]}, "validation_failed"),
    ({"precedence": RULES + [{"before": "pack 0", "after": "fill 0"}]}, "validation_failed"),
])
def test_caps_and_invalid_input_cannot_offer_a_proposal(change, status):
    result = post(request(**change))
    assert result["status"] == status and result["message"]
    assert result["proposed_layout"] is None and result["change_list"] == []


def test_topological_order_for_tasks_remaining_on_same_station():
    locks = [{"operation": k, "station_id": k.split()[0]} for k in ORDER]
    # Same-station precedence opposes input array order; station assignment alone cannot enforce this.
    rules = [{"before": "fill 2", "after": "fill 0"}, {"before": "fill 0", "after": "fill 1"}]
    payload = request(locks=locks, precedence=rules)
    payload["layout"]["stations"][1]["num_machines"] = 2  # reducible while locks are honored
    result = post(payload)
    assert result["status"] == "optimal"
    p = result["proposed_layout"]
    assert [op["name"] for op in p["stations"][0]["operations"]] == ["Seal", "Dose", "Fill"]


@pytest.mark.parametrize("case", ["branch", "manual", "hybrid", "flat", "shared"])
def test_general_layout_still_simulates_and_can_optimize(case):
    layout = sample("branch" if case == "branch" else "serial")
    if case == "manual":
        layout["stations"][0]["has_machine"] = False
        for op in layout["stations"][0]["operations"]:
            op["operators_required"] = 1
    if case == "hybrid":
        layout["stations"][0]["operations"][0]["operators_required"] = 1
    if case == "flat":
        layout["stations"][0]["operations"] = []
    if case == "shared":
        layout["lines"] = [{"id": x, "name": x} for x in ["L1", "L2"]]
        layout["sources"][0]["line_id"] = "L1"
        layout["stations"][0]["line_ids"] = ["L1", "L2"]
    assert post(request(layout), "validate")["valid"]
    assert post(request(layout), "run")["throughput"] > 0
    result = post(request(layout, precedence=[], operator_cap=3))
    assert result["status"] == "feasible_timeout" and result["verification"] == "resource_search"
    assert result["proposed_layout"]["applied_operator_count"] <= 3


def test_labor_pool_resolution_and_upper_limits():
    layout = Layout.model_validate(sample())
    config = SimulationConfig.model_validate(CONFIG)
    assert _resolve_operator_capacity(layout, config.model_copy(update={"operator_count": 6})) == 6
    assert _resolve_operator_capacity(layout, config.model_copy(update={"operator_count": None})) == 4
    layout.operator_pools.clear()
    assert _resolve_operator_capacity(layout, config.model_copy(update={"operator_count": None})) == 0
    model = serial_line.make_instance(layout, OptimizeConstraints(machine_cap=2, allow_add_machines=False), config)
    assert model["cap"] == 2
    assert [s["max"] for s in model["stations"]] == [2, 1]


def test_omitted_and_explicit_empty_precedence():
    layout = Layout.model_validate(sample()); config = SimulationConfig.model_validate(CONFIG)
    assert serial_line.make_instance(layout, OptimizeConstraints(), config)["precedences"] == list(zip(ORDER, ORDER[1:]))
    assert serial_line.make_instance(layout, OptimizeConstraints(precedence=[]), config)["precedences"] == []


def test_reject_partial_incumbent_before_proposing(monkeypatch):
    monkeypatch.setattr(study_solver, "solve", lambda *a, **k: {
        "status": "optimal", "machines": [1, 1], "assignment": {"fill 0": 0}, "gap_pct": 0,
    })
    result = post(request())
    assert result["status"] == "validation_failed" and result["proposed_layout"] is None


def test_timed_out_without_incumbent_has_no_proposal(monkeypatch):
    monkeypatch.setattr(study_solver, "solve", lambda *a, **k: {"status": "no_feasible_timeout"})
    payload = request()
    payload["config"]["operator_count"] = 0
    result = post(payload)
    assert result["status"] == "no_feasible_timeout" and result["proposed_layout"] is None


@pytest.mark.parametrize("gap", [None, 7.25])
def test_verified_timeout_keeps_uncertified_gap(monkeypatch, gap):
    monkeypatch.setattr(study_solver, "solve", lambda *a, **k: {
        "status": "feasible_timeout", "machines": [1,1],
        "assignment": {"fill 0":0, "fill 1":0, "fill 2":1, "pack 0":1}, "gap_pct":gap,
    })
    result = post(request(locks=[], operation_eligibility={"fill 2": ["pack"]}))
    assert result["status"] == "feasible_timeout" and result["optimality_gap_pct"] == gap
    assert result["proposed_layout"] is not None

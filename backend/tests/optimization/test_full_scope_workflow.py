"""Synthetic fixtures and real /run → /optimize → /run round trips."""
import json
from copy import deepcopy
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.optimization import resource_search
from app.simulation.models import Layout

ROOT = Path(__file__).resolve().parents[3]
PREFIX = "/api/v1/operations-assistant/simulator"
CONFIG = {"duration_seconds": 3600, "warmup_seconds": 600, "seed": 12345,
          "target_throughput": 60, "takt_time": 60}


def operation(name, seconds=15, workers=1):
    return {"name": name, "cycle_time": seconds, "operators_required": workers}


def station(sid, machines=2, equipped=True, ops=None, lines=(), **settings):
    return {"id": sid, "name": sid.title(), "x": 200, "y": 170, "cycle_time": 15,
            "num_machines": machines, "has_machine": equipped, "operators_required": 1,
            "operations": [operation("Process")] if ops is None else ops,
            "line_ids": list(lines), "variability": 0, **settings}


def source(sid="feed", rate=60, line=None, **settings):
    return {"id": sid, "name": sid.title(), "x": 50, "y": 170, "arrival_rate": rate,
            "batch_size": 1, "variability": 0, "line_id": line, **settings}


def sink(sid="done", line=None):
    return {"id": sid, "name": sid.title(), "x": 580, "y": 170, "line_id": line}


def build(stations, edges, *, sources=None, sinks=None, buffers=None, lines=None, workers=4):
    return {"schema_version":3, "sources":sources or [source()], "sinks":sinks or [sink()],
            "stations":stations, "buffers":buffers or [], "lines":lines or [],
            "operator_pools":[{"id":"labor", "name":"Shift team", "count":workers, "x":40, "y":45}],
            "connections":[{"id":f"edge-{n}", "source_id":a, "target_id":b, **(extra[0] if extra else {})}
                           for n,(a,b,*extra) in enumerate(edges)]}


def cases():
    serial = json.loads((ROOT / "docs/optimization-study/samples/serial-canning.json").read_text())
    serial["operator_pools"] = []
    path = [("feed","prep"), ("prep","pack"), ("pack","done")]
    split = [("feed","prep"), ("prep","left"), ("prep","right"), ("left","done"), ("right","done")]
    lines = [{"id":"a", "name":"Line A", "target_throughput":30, "priority":0},
             {"id":"b", "name":"Line B", "target_throughput":30, "priority":1}]
    feeds = [source("feed-a",30,"a"),source("feed-b",30,"b")]
    exits = [sink("done-a","a"),sink("done-b","b")]
    shared = [("feed-a","prep-a"),("feed-b","prep-b"),("prep-a","shared"),("prep-b","shared"),
              ("shared","done-a"),("shared","done-b")]
    def shared_case(schedule):
        return build([station("prep-a",lines=["a"]),station("prep-b",lines=["b"]),
                      station("shared",lines=["a","b"],shared_schedule=schedule)],
                     shared,sources=feeds,sinks=exits,lines=lines)

    return {
        "A": serial,
        "B": build([station("prep", equipped=False), station("pack", equipped=False)], path),
        "C": build([station("prep",ops=[operation("Load",10),operation("Heat",18,0)]), station("pack")], path),
        "D": build([station("prep",ops=[]),station("pack",ops=[])],path),
        "E": build([station("prep",split_mode="either"),station("left"),station("right")],split),
        "F": build([station("prep",split_mode="all"),station("left"),station("right"),station("merge")],
                   [*split[:3],("left","merge"),("right","merge"),("merge","done")]),
        "G": build([station("prep-a",lines=["a"]),station("prep-b",lines=["b"])],
                   [("feed-a","prep-a"),("feed-b","prep-b"),("prep-a","done-a"),("prep-b","done-b")],
                   sources=feeds,sinks=exits,lines=lines),
        "H": shared_case("fcfs"),
        "I-round-robin": shared_case("round_robin"),
        "I-priority": shared_case("priority"),
        "J": build([station("prep-a",lines=["a"]),station("prep-b",lines=["b"])],
                   [("feed-a","buffer",{"transport_mode":"conveyor","distance":3,"speed":1}),
                    ("buffer","prep-a"),("feed-b","prep-b"),("prep-a","done-a"),("prep-b","done-b")],
                   buffers=[{"id":"buffer","name":"Incoming","x":100,"y":170,"capacity":8,"line_id":"a"}],
                   sources=feeds,sinks=exits,lines=lines),
        "O": build([station("prep",reliability=95,scrap_rate=0.03,setup_time=2,ops=[operation("Prep",10)]),
                     station("pack")], path, sources=[{**source(rate=72), "batch_size":2,"variability":0.15}]),
    }


def tradeoff_case():
    return build([
        station("prep", ops=[operation("Load",20), operation("Automatic dwell",35,0)]),
        station("pack", ops=[operation("Pack",23)]),
    ], [("feed","prep"), ("prep","pack"), ("pack","done")],
        sources=[{**source(rate=60), "batch_size":2}])


def fixed_demand_savings_case():
    return build([station("prep", 2, ops=[operation("Process", 20, 1)])],
                 [("feed", "prep"), ("prep", "done")],
                 sources=[source(rate=60)], workers=2)


@pytest.mark.parametrize("weights, expected", [
    ((1,1), (1,3)), ((3,1), (1,3)), ((1,3), (2,2)),
])
def test_objective_actually_changes_the_staffing_machine_tradeoff(weights, expected):
    layout = tradeoff_case()
    with TestClient(app) as client:
        result = post(client,"optimize",layout, constraints={
            "operator_weight":weights[0], "machine_weight":weights[1],
            # Require the fixture to downsize the starting four-worker pool.
            # The weights then choose between the remaining allocations.
            "operator_cap":3,
            "utilization_ceiling":0.95,
        })
        assert result["verification"] == "resource_search", result["message"]
        candidate = result["proposed_layout"]
        assert (candidate["applied_operator_count"], sum(s["num_machines"] for s in candidate["stations"])) == expected
        assert post(client,"run",candidate)["throughput"] == 60
        print("L", weights, expected, result["after_metrics"]["throughput"])


def optimization_settings(case, layout):
    locks = [{"operation":f"{s['id']} {i}", "station_id":s["id"]}
             for s in layout["stations"] for i in range(max(1,len(s["operations"])))]
    constraints = {"locks":locks, "operator_weight":3 if case == "B" else 1,
                   "machine_weight":3 if case in ("A","D") else 1,
                   "utilization_ceiling":0.85, "allow_add_machines":False}
    if case == "A":
        constraints["operation_eligibility"] = {"fill 2": ["pack"]}
        constraints["locks"] = [lock for lock in locks if lock["operation"] != "fill 2"]
    return constraints


def post(client, endpoint, layout, config=CONFIG, **kwargs):
    response = client.post(f"{PREFIX}/{endpoint}",json={"layout":layout,"config":config,**kwargs})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("case", cases())
def test_operational_roundtrip(case):
    layout = cases()[case]
    initial = deepcopy(layout)
    args = {**CONFIG, "target_throughput":50, "takt_time":72} if case == "O" else CONFIG
    constraints = optimization_settings(case, layout)
    if case == "O":
        constraints.update(machine_cap=2, operator_cap=2, per_station_machine_limit=1)
    with TestClient(app) as client:
        baseline = post(client,"run",layout,args)
        result = post(client,"optimize",layout,args,constraints=constraints)
        assert result["status"] in {"optimal","feasible_timeout"}, result["message"]
        assert result["paired_runs"] == 3
        candidate = result["proposed_layout"]
        applied = post(client,"run",candidate,args)
    assert layout == initial
    assert candidate["applied_operator_count"] == applied["total_operators"]
    assert applied["throughput"] == result["after_metrics"]["throughput"]
    assert baseline["throughput"] == result["before_metrics"]["throughput"]
    assert applied["throughput"] >= baseline["throughput"] * 0.995
    assert [line["throughput"] for line in applied["lines"]] == [line["throughput"] for line in result["after_metrics"]["lines"]]
    assert Layout.model_validate(layout).connections == Layout.model_validate(candidate).connections
    if case != "A":
        assert [s.operations for s in Layout.model_validate(candidate).stations] == [s.operations for s in Layout.model_validate(initial).stations]
        assert result["optimality_gap_pct"] is None
        assert applied["total_operators"] < baseline["total_operators"]
    for i, s in enumerate(candidate["stations"]):
        assert s["shared_schedule"] == initial["stations"][i].get("shared_schedule","fcfs")
    if case == "B":
        assert applied["total_operators"] == 1
        assert not any(c["kind"] == "machine_delta" for c in result["change_list"])
    if case == "A":
        assert result["verification"] == "serial_milp" and [s["num_machines"] for s in candidate["stations"]] == [1,1]
    print(case, baseline["throughput"], applied["throughput"], baseline["total_operators"], applied["total_operators"],
          [s["num_machines"] for s in candidate["stations"]], result["status"])


def test_parallel_workers_cannot_be_saved_at_the_cost_of_demand():
    layout = cases()["F"]
    for s in layout["stations"]:
        s["operations"] = [operation("Work",40 if s["id"] in {"left","right"} else 8)]
    with TestClient(app) as client:
        before = post(client,"run",layout)
        reduced = post(client,"run",{**layout,"applied_operator_count":1})
        assert reduced["throughput"] < before["throughput"]
        result = post(client,"optimize",layout,constraints={"operator_cap":1})
    assert result["proposed_layout"] is None


def test_underdemand_baseline_can_add_capacity_instead_of_cutting_service():
    layout = build([station("prep", machines=1, ops=[operation("Prepare",50)]),
                    station("pack", machines=1, ops=[operation("Pack",40)])],
                   [("feed","prep"), ("prep","pack"), ("pack","done")], workers=1)
    with TestClient(app) as client:
        baseline = post(client, "run", layout)
        result = post(client, "optimize", layout, constraints={"allow_add_machines":True, "machine_cap":4})
        assert result["proposed_layout"] is not None, result["message"]
        after = post(client, "run", result["proposed_layout"])
    assert baseline["throughput"] < 60 <= after["throughput"]
    assert after["total_operators"] > baseline["total_operators"]
    assert sum(s["num_machines"] for s in result["proposed_layout"]["stations"]) <= 4
    print("Demand recovery", baseline["throughput"], after["throughput"])


def test_complex_precedence_and_pool_caps_do_not_change_the_input():
    layout = cases()["G"]
    with TestClient(app) as client:
        result = post(client, "optimize", layout, constraints={
            "precedence":[{"before":"prep-a 0", "after":"prep-b 0"}],
        })
        assert result["status"] == "validation_failed" and "Cannot guarantee" in result["message"]
        result = post(client, "optimize", layout, constraints={
            "locks":[{"operation":"prep-a 0", "station_id":"prep-b"}],
        })
        assert result["status"] == "infeasible" and result["binding_category"] == "locks"
        layout["stations"][0]["operations"][0]["operators_required"] = 2
        result = post(client, "optimize", layout, constraints={"operator_cap":1})
        assert result["status"] == "infeasible" and result["binding_category"] == "operator_cap"
    assert result["proposed_layout"] is None


def test_budget_expiry_has_no_unverified_result(monkeypatch):
    monkeypatch.setattr(resource_search, "CANDIDATE_LIMIT", 0)
    with TestClient(app) as client:
        result = post(client,"optimize",cases()["C"],constraints={"operator_weight":3})
    assert result["status"] == "no_feasible_timeout"
    assert result["optimality_gap_pct"] is None and result["proposed_layout"] is None
    assert "limit of 0 candidate allocations" in result["message"]
    assert "no verified improvement" in result["message"]

if __name__ == "__main__":
    import sys

    examples = {**cases(), "L": tradeoff_case(), "fixed-shortfall": fixed_demand_savings_case()}
    json.dump({key: Layout.model_validate(layout).model_dump(mode="json")
               for key, layout in examples.items()}, sys.stdout)

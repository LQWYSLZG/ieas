"""Independent 400→600-unit demand-change fixtures and solve/Apply replays."""
from copy import deepcopy
from itertools import product
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.optimization.resource_search import keeps_service, preserves_flow
from app.simulation.engine import run_simulation
from app.simulation.models import Layout, SimulationConfig
from tests.optimization.test_full_scope_workflow import build, fixed_demand_savings_case, operation, post, sink, source, station

PRODUCTIVE_SECONDS = 7.5 * 3600
TEST_SEEDS = (12345, 17291, 24107)


def settings(daily):
    return dict(duration_seconds=PRODUCTIVE_SECONDS, warmup_seconds=300,
                takt_time=PRODUCTIVE_SECONDS / daily, target_throughput=daily / 7.5, seed=TEST_SEEDS[0])


def examples():
    path = [("feed","prep"),("prep","pack"),("pack","done")]
    one = [("feed","prep"),("prep","done")]
    bare = [source(rate=0)]
    both = build([station("prep",1,ops=[operation("Process",50,1)])], one, sources=bare,workers=1)
    partial = build([station("prep",1,ops=[operation("Process",50,1)]),
                     station("pack",1,ops=[operation("Pack",14,1)])], path, sources=bare, workers=1)
    shared = build([station("prep",1,ops=[operation("Process",50,1)],lines=["a","b"])],
                   [("a-in","prep"),("b-in","prep"),("prep","a-out"),("prep","b-out")],
                   sources=[source("a-in",0,"a"),source("b-in",0,"b")],
                   sinks=[sink("a-out","a"),sink("b-out","b")],
                   lines=[{"id":"a","name":"Line A","target_throughput":35},
                          {"id":"b","name":"Line B"}], workers=1)
    return {
        "sufficient": (build([station("prep",2,ops=[operation("Process",25,0)])], one, sources=bare,workers=1), {}),
        "rebalance": (build([station("prep",1,ops=[operation("Dose",24,0), operation("Fill",12,0), operation("Seal",13,0)]),
                             station("pack",1,ops=[operation("Pack",21,0)])], path, sources=bare, workers=1),
                      {"allow_add_machines":False, "locks":[], "operation_eligibility":{"prep 2":["pack"]}}),
        "workers": (build([station("prep",1,equipped=False,ops=[operation("Prepare",27,1)]),
                           station("pack",1,equipped=False,ops=[operation("Pack",27,1)])], path, sources=bare,workers=1), {}),
        "machines": (build([station("prep",1,ops=[operation("Process",50,0)])],one,sources=bare,workers=1), {}),
        "both": (both, {}),
        "prohibited": (both, {"allow_add_machines":False}),
        "machine_cap": (partial, {"machine_cap":2}),
        "operator_cap": (both, {"operator_cap":1}),
        "scrap": (build([station("prep",2,ops=[operation("Process",15,0)],scrap_rate=25)],
                        one,sources=[{**source(rate=0),"batch_size":2}],workers=1), {}),
        "shared": (shared, {}),
    }


def independent_minimum(layout, weights):
    """Enumerate cheap integer allocations ourselves and simulate all of them."""
    options = []
    for slots in product(range(1, 4), repeat=len(layout["stations"])):
        machines = sum(n for n,s in zip(slots,layout["stations"]) if s["has_machine"])
        for workforce in range(4):
            if workforce < max(o["operators_required"] for s in layout["stations"] for o in s["operations"]):
                continue
            model = Layout.model_validate({**layout, "applied_operator_count":workforce,
                                          "stations":[{**s,"num_machines":n} for s,n in zip(layout["stations"],slots)]})
            samples = [run_simulation(model,SimulationConfig(**{**settings(600),"seed":seed})) for seed in TEST_SEEDS]
            if all(r.throughput >= 80 and all(l.throughput >= (l.target_throughput or 0) for l in r.lines)
                   and all(sm.utilization <= 85.15 for sm in r.stations) for r in samples):
                options.append(weights[0] * workforce + weights[1] * machines)
    return min(options)


@pytest.mark.parametrize("case",examples())
def test_400_to_600_with_apply_replay(case):
    layout, flags = deepcopy(examples()[case])
    original = deepcopy(layout)
    with TestClient(app) as client:
        old = post(client,"run",layout,settings(400))
        fresh = post(client,"run",layout,settings(600))
        result = post(client,"optimize",layout,settings(600),constraints=flags)
        assert old["target_throughput"] == pytest.approx(53.333333)
        assert fresh["target_throughput"] == 80
        assert result["before_metrics"]["throughput"] == fresh["throughput"]
        assert result["before_metrics"]["source_raw_rates"] == fresh["source_raw_rates"]
        assert result["demand_checks"][0]["target_units_per_hour"] == 80
        assert layout == original

        proposed = result["proposed_layout"]
        if case in ("prohibited","operator_cap"):
            assert proposed is None
            assert result["demand_checks"][0]["attainment"] == "shortfall"
            print(case, old["throughput"], fresh["throughput"], "no proposal", result["demand_checks"][0])
            return

        assert proposed is not None, result["message"]
        for seed in TEST_SEEDS:
            replay = post(client,"run",proposed,{**settings(600),"seed":seed})
            if seed == TEST_SEEDS[0]:
                assert replay["throughput"] == result["after_metrics"]["throughput"]
            assert replay["total_operators"] == proposed["applied_operator_count"]
            assert [s["num_machines"] for s in proposed["stations"]] == [s.num_machines for s in Layout.model_validate(proposed).stations]
            if case == "machine_cap":
                assert replay["throughput"] > fresh["throughput"] and replay["throughput"] < 80
            elif case != "scrap":
                assert replay["throughput"] >= 80, (case,seed,replay["throughput"])
        if case == "both":
            expected_nominal = sum(3600 * s["num_machines"] / sum(o["cycle_time"] for o in s["operations"])
                                   for s in proposed["stations"])
            assert replay["nominal_serial_rate"] == expected_nominal >= replay["throughput"]
            assert not any(r["element_id"] == "line_ceiling" for r in replay["recommendations"])
        assert [s["arrival_rate"] for s in proposed["sources"]] == [s["arrival_rate"] for s in layout["sources"]]
        if case == "machine_cap":
            assert sum(s["num_machines"] for s in proposed["stations"]) <= flags["machine_cap"]
            assert result["demand_checks"][0]["attainment"] == "shortfall"
        elif case == "rebalance":
            assert any(item["kind"] == "operation_move" for item in result["change_list"])
            assert sum(s["num_machines"] for s in proposed["stations"]) == sum(s["num_machines"] for s in layout["stations"])
        elif case == "scrap":
            q = fresh["source_raw_rates"]["feed"]
            assert q >= 80 / (1 - layout["stations"][0]["scrap_rate"]/100)
            assert q == result["after_metrics"]["source_raw_rates"]["feed"]
        else:
            weights = (1,1)
            assert proposed["applied_operator_count"] + sum(
                s["num_machines"] for s in proposed["stations"] if s["has_machine"]
            ) == independent_minimum(layout,weights)
            assert all(row["attainment"] == "met" for row in result["demand_checks"])
        print(case, old["throughput"], fresh["throughput"], result["after_metrics"]["throughput"],
              proposed["applied_operator_count"], [s["num_machines"] for s in proposed["stations"]],
              result["demand_checks"])


def test_manual_raw_overrides_and_batches_preserve_the_configured_supply():
    layout = deepcopy(examples()["scrap"][0])
    layout["sources"][0]["arrival_rate"] = 80
    with TestClient(app) as client:
        result = post(client,"run",layout,settings(600))
        assert result["source_raw_rates"] == {"feed":80}
        assert 50 < result["throughput"] < 70
        proposal = post(client,"optimize",layout,settings(600),constraints={})
    assert proposal["before_metrics"]["source_raw_rates"] == {"feed":80}
    assert proposal["demand_checks"][0]["attainment"] == "shortfall"


def test_partially_automatic_sources_share_residual_and_explicit_line_b_cannot_be_hidden():
    layout = deepcopy(examples()["shared"][0])
    layout["stations"][0]["num_machines"] = 4
    layout["stations"][0]["operations"][0]["cycle_time"] = 8
    layout["operator_pools"][0]["count"] = 4
    layout["sources"][0]["arrival_rate"] = 65
    layout["sources"][1]["arrival_rate"] = 20
    layout["lines"][0]["target_throughput"] = 40
    layout["lines"][1]["target_throughput"] = 40
    with TestClient(app) as client:
        baseline = post(client,"run",layout,settings(600))
        result = post(client,"optimize",layout,settings(600),constraints={})
        assert baseline["throughput"] >= 80
        assert result["demand_checks"][0]["attainment"] == "met"
        assert result["demand_checks"][2]["scope"] == "Line B"
        assert result["demand_checks"][2]["attainment"] == "shortfall"

    # Add an automatic source to the same line. Its residual is 40-20,
    # despite the factory request and its batch size both being larger.
    layout["sources"].append({**source("b-extra",0,"b"), "batch_size":3})
    layout["connections"].append({"id":"extra","source_id":"b-extra","target_id":"prep"})
    with TestClient(app) as client:
        run = post(client,"run",layout,settings(600))
    assert run["source_raw_rates"]["a-in"] == 65
    assert run["source_raw_rates"]["b-in"] == 20
    assert 20 <= run["source_raw_rates"]["b-extra"] < 20 + 3 / ((PRODUCTIVE_SECONDS - 300) / 3600)
    assert [line["target_throughput"] for line in run["lines"]] == [40,40]


def test_same_line_automatic_sources_do_not_duplicate_global_demand():
    layout = deepcopy(examples()["sufficient"][0])
    layout["sources"].append({**source("second",0),"batch_size":2})
    layout["connections"].append({"id":"another","source_id":"second","target_id":"prep"})
    with TestClient(app) as client:
        loaded = post(client,"run",layout,settings(600))
    assert 40 <= loaded["source_raw_rates"]["feed"] < 40.14
    assert 40 <= loaded["source_raw_rates"]["second"] < 40.28
    assert loaded["throughput"] == pytest.approx(80,abs=.4)


@pytest.mark.parametrize(("daily", "attainment"), [(300, "met"), (600, "shortfall")])
def test_fixed_demand_savings_preserve_throughput(daily, attainment):
    # At 60 raw units/hour, a 20-second station can keep up with one
    # machine and one operator. A second machine and operator cannot
    # close the 80-unit/hour target's materials shortfall.
    layout = fixed_demand_savings_case()
    config = settings(daily)
    with TestClient(app) as client:
        result = post(client, "optimize", layout, config, constraints={})
        proposed = result["proposed_layout"]
        assert proposed is not None, result["message"]
        assert proposed["applied_operator_count"] == 1
        assert proposed["stations"][0]["num_machines"] == 1
        assert result["demand_checks"][0]["attainment"] == attainment
        if attainment == "shortfall":
            assert result["demand_checks"][0]["max_shortfall_units_per_hour"] == 20
            assert "without increasing the measured shortfall" in result["message"]
        for seed in TEST_SEEDS:
            pair = {**config, "seed": seed}
            before = post(client, "run", layout, pair)
            replay = post(client, "run", proposed, pair)
            assert replay["throughput"] == before["throughput"] == 60
            assert replay["total_operators"] == 1
            assert replay["source_raw_rates"] == before["source_raw_rates"]


def test_savings_cannot_worsen_an_existing_line_shortfall():
    before = SimpleNamespace(throughput=100, lines=[
        SimpleNamespace(line_id="a", throughput=60),
        SimpleNamespace(line_id="b", throughput=40),
    ])
    shifted = SimpleNamespace(throughput=100, lines=[
        SimpleNamespace(line_id="a", throughput=60.1),
        SimpleNamespace(line_id="b", throughput=39.9),
    ])
    targets = {None: 100, "a": 50, "b": 50}
    assert keeps_service(before, before, targets, resolution=.15)
    assert not keeps_service(before, shifted, targets, resolution=.15)


def test_savings_cannot_hide_a_slower_line_in_factory_averages():
    before = SimpleNamespace(wip_total=3, avg_lead_time=60, lines=[
        SimpleNamespace(line_id="a", wip_total=1, avg_lead_time=50),
        SimpleNamespace(line_id="b", wip_total=2, avg_lead_time=70),
    ])
    after = SimpleNamespace(wip_total=2.9, avg_lead_time=59, lines=[
        SimpleNamespace(line_id="a", wip_total=0.6, avg_lead_time=46),
        SimpleNamespace(line_id="b", wip_total=2.3, avg_lead_time=72),
    ])
    assert not preserves_flow([before], [after])


def test_savings_reject_same_throughput_with_longer_lead_time():
    layout = build([station("prep", 2, cycle_time=37, ops=[], operators_required=0, variability=.5)],
                   [("feed", "prep"), ("prep", "done")],
                   sources=[source(rate=82, variability=.8)])
    layout["operator_pools"] = []
    one_machine = deepcopy(layout)
    one_machine["stations"][0]["num_machines"] = 1
    with TestClient(app) as client:
        for seed in TEST_SEEDS:
            config = {**settings(600), "seed": seed}
            current = post(client, "run", layout, config)
            cheaper = post(client, "run", one_machine, config)
            assert cheaper["throughput"] == current["throughput"] >= 80
            assert cheaper["avg_lead_time"] > current["avg_lead_time"] + 1
        proposal = post(client, "optimize", layout, settings(600), constraints={"utilization_ceiling":.95})
    assert proposal["status"] == "no_improvement"
    assert proposal["proposed_layout"] is None
    assert "Lower-resource options increased WIP or lead time" in proposal["message"]


if __name__ == "__main__":
    print(json.dumps({name:{"layout":Layout.model_validate(layout).model_dump(mode="json"),"constraints":flags}
                      for name,(layout,flags) in examples().items()}))

"""Endpoint regressions for the independent Factory Simulator audit."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.optimization.test_demand_expansion import settings
from tests.optimization.test_full_scope_workflow import PREFIX, build, operation, post, source, station


def test_demand_floor_protects_against_an_overloaded_supply_queue():
    layout = build([station("prep", 2, ops=[operation("Fill", 44, 0)])],
                   [("feed", "prep"), ("prep", "done")], sources=[source(rate=120)], workers=1)
    with TestClient(app) as client:
        baseline = post(client, "run", layout, settings(600))
        assert baseline["throughput"] == 120

        result = post(client, "optimize", layout, settings(600), constraints={"utilization_ceiling": 1})
        assert result["proposed_layout"]["stations"][0]["num_machines"] == 2
        replay = post(client, "run", result["proposed_layout"], settings(600))
        assert replay["throughput"] == baseline["throughput"]
        assert replay["wip_total"] == baseline["wip_total"]
        assert replay["avg_lead_time"] == baseline["avg_lead_time"]

        # A one-machine cap is an explicit constraint. Under that constraint
        # the result can trade excess output for compliance, with a warning.
        limited = post(client, "optimize", layout, settings(600), constraints={
            "per_station_machine_limit": 1, "utilization_ceiling": 1,
        })
        assert limited["proposed_layout"]["stations"][0]["num_machines"] == 1
        capped_replay = post(client, "run", limited["proposed_layout"], settings(600))
        assert 80 <= capped_replay["throughput"] < baseline["throughput"]
        assert capped_replay["wip_total"] > baseline["wip_total"]
        assert capped_replay["avg_lead_time"] > baseline["avg_lead_time"]
        assert "higher WIP or longer lead time" in limited["message"]


def test_scrap_full_denominator_and_no_heuristic_gain_claim():
    layout = build([station("prep", 1, ops=[operation("Fill", 15, 0)], scrap_rate=99)],
                   [("feed", "prep"), ("prep", "done")], workers=1)
    with TestClient(app) as client:
        result = post(client, "run", layout, settings(600))
    assert result["throughput"] < 3
    assert result["stations"][0]["scrap_pct"] > 95
    assert all(r.get("estimated_throughput_gain_pct") is None for r in result["recommendations"])


def test_shared_labor_reports_observed_wait():
    layout = build([station("prep", 2, equipped=False, ops=[operation("Fill", 50, 1)])],
                   [("feed", "prep"), ("prep", "done")], sources=[source(rate=120)], workers=1)
    with TestClient(app) as client:
        result = post(client, "run", layout, settings(600))
    assert result["operators"][0]["avg_wait_time"] > 0
    assert result["operators"][0]["required"] == 1
    assert result["throughput"] == pytest.approx(72, abs=.2)


def test_balance_response_addresses_named_stations_by_id():
    layout = build([station("prep", 1, ops=[operation("Seal", 25, 0)]),
                    station("pack", 1, ops=[operation("Seal", 20, 0)])],
                   [("feed", "prep"), ("prep", "pack"), ("pack", "done")], workers=1)
    with TestClient(app) as client:
        response = client.post(f"{PREFIX}/balance", json={"layout": layout, "takt_time": 40})
    assert response.status_code == 200, response.text
    assert response.json()["assignment"] == {"prep": ["prep 0"], "pack": ["pack 0"]}


def test_verified_relocation_preserves_equipment_total_and_expands_capacity():
    layout = build([station("prep", 1, ops=[operation("Fill", 50, 0)]),
                    station("pack", 2, ops=[operation("Seal", 15, 0)])],
                   [("feed", "prep"), ("prep", "pack"), ("pack", "done")], sources=[source(rate=0)])
    config = settings(600)
    with TestClient(app) as client:
        before = post(client, "run", layout, config)
        ordinary = post(client, "optimize", layout, config, constraints={"allow_add_machines": False})
        result = post(client, "optimize", layout, config, constraints={
            "allow_add_machines": False, "machine_cap": 3,
            "machine_relocation_groups": {"prep": "verified", "pack": "verified"},
        })
        assert result["proposed_layout"], result["message"]
        replay = post(client, "run", result["proposed_layout"], config)
    assert before["throughput"] == 72
    assert ordinary["demand_checks"][0]["attainment"] == "shortfall"
    assert [s["num_machines"] for s in result["proposed_layout"]["stations"]] == [2, 1]
    assert replay["throughput"] == result["after_metrics"]["throughput"] >= 80
    print("relocation", before["throughput"], replay["throughput"], result["change_list"])


def test_compatible_hybrid_move_keeps_order_and_duplicate_identity():
    layout = build([station("prep", 1, equipped=False, ops=[operation("Check", 32, 1), operation("Check", 16, 1)]),
                    station("pack", 1, ops=[operation("Seal", 20, 0)])],
                   [("feed", "prep"), ("prep", "pack"), ("pack", "done")], sources=[source(rate=0)], workers=2)
    permitted = {"prep 1": ["pack"]}
    config = settings(600)
    with TestClient(app) as client:
        before = post(client, "run", layout, config)
        balanced = client.post(f"{PREFIX}/balance", json={"layout": layout, "takt_time": 45,
                               "operation_eligibility": permitted}).json()
        response = post(client, "optimize", layout, config,
                        constraints={"operation_eligibility": permitted, "machine_cap": 1})
        assert response["proposed_layout"], response["message"]
        assert response["proposed_layout"]["stations"][0]["operations"][0]["cycle_time"] == 32
        replay = post(client, "run", response["proposed_layout"], config)
    assert balanced["applicable"]
    assert balanced["assignment"] == {"prep": ["prep 0"], "pack": ["prep 1", "pack 0"]}
    assert any("Check [prep 1]" in item["description"] for item in response["change_list"])
    assert before["throughput"] == pytest.approx(75, abs=.15)
    assert replay["throughput"] == response["after_metrics"]["throughput"] >= 80
    print("hybrid rebalancing", before["throughput"], replay["throughput"], balanced["assignment"])


def test_shared_worker_meets_demand_without_sum_of_station_warning():
    layout = build([station("prep", 1, equipped=False, ops=[operation("Prep", 10, 1)]),
                    station("pack", 1, equipped=False, ops=[operation("Pack", 10, 1)])],
                   [("feed", "prep"), ("prep", "pack"), ("pack", "done")],
                   sources=[source(rate=0)], workers=1)
    with TestClient(app) as client:
        result = post(client, "run", layout, settings(600))
    assert result["throughput"] >= 80
    assert result["operators"][0]["required"] == result["operators"][0]["peak_busy"] == 1
    assert result["operators"][0]["avg_wait_time"] == 0
    assert result["labor_utilization"] == pytest.approx(100 * 80 * 20 / 3600, abs=.2)
    assert not any(r["problem"] == "labor_constraint" for r in result["recommendations"])


def test_parallel_branch_scrap_rejects_the_joined_unit():
    layout = build([
        station("fork", 1, ops=[operation("Fork", 2, 0)], split_mode="all"),
        station("left", 1, ops=[operation("Left", 2, 0)], scrap_rate=50),
        station("right", 1, ops=[operation("Right", 2, 0)]),
        station("join", 1, ops=[operation("Join", 2, 0)]),
    ], [("feed", "fork"), ("fork", "left"), ("fork", "right"), ("left", "join"),
        ("right", "join"), ("join", "done")], sources=[source(rate=120)])
    with TestClient(app) as client:
        result = post(client, "run", layout, settings(600))
    scrap = next(s for s in result["stations"] if s["station_id"] == "left")
    assert scrap["scrap_pct"] == pytest.approx(50, abs=5)
    assert result["throughput"] == pytest.approx(120 * (1 - scrap["scrap_pct"] / 100), abs=.6)
    print("all split scrap", scrap["scrap_pct"], result["throughput"])


@pytest.mark.parametrize("count", [10, 25, 50])
def test_larger_layouts_keep_measured_output_and_terminate(count):
    from time import monotonic

    ids = ["feed", *(f"station-{i}" for i in range(count)), "done"]
    layout = build([station(sid, 2, equipped=i % 2 == 0,
                            ops=[operation("Work", 1, i % 2)])
                    for i, sid in enumerate(ids[1:-1])],
                   list(zip(ids, ids[1:])), sources=[source(rate=0)])
    config = dict(duration_seconds=1800, warmup_seconds=120, target_throughput=60, seed=168)
    started = monotonic()
    with TestClient(app) as client:
        response = post(client, "optimize", layout, config, constraints={})
        assert response["proposed_layout"], response["message"]
        replay = post(client, "run", response["proposed_layout"], config)
    assert monotonic() - started < 48
    assert response["after_metrics"]["throughput"] == replay["throughput"] >= 60
    assert "of up to 64 allocations" in response["message"]
    assert all(s["num_machines"] == 2 for s in response["proposed_layout"]["stations"] if not s["has_machine"])
    print("scale", count, response["status"], replay["throughput"], response["message"])


def test_a_connected_secondary_source_cannot_feed_a_dead_end():
    layout = build([station("prep", 1), station("dead-end", 1)], [
        ("feed", "prep"), ("prep", "done"), ("second", "dead-end"),
    ], sources=[source(), source("second", 10)])
    with TestClient(app) as client:
        response = client.post(f"{PREFIX}/run", json={"layout": layout, "config": settings(600)})
    assert response.status_code == 422
    assert "dead-end" in response.json()["detail"]


def test_per_line_time_shares_match_reported_factory_buckets():
    config = settings(600)
    layout = build([station("prep", 1, ops=[operation("Fill", 50, 1)])],
                   [("feed", "prep"), ("prep", "done")], sources=[source(rate=0)], workers=1)
    with TestClient(app) as client:
        result = post(client, "run", layout, config)
    station_metrics = result["stations"][0]
    share = result["lines"][0]["stations"][0]["line_shares"][0]
    assert share["busy_pct"] == station_metrics["utilization"] == 100
    assert share["starved_pct"] == station_metrics["starved_pct"] == 0
    assert sum(share[key] for key in ("busy_pct", "starved_pct", "blocked_pct", "down_pct", "idle_pct")) == pytest.approx(100, abs=.1)

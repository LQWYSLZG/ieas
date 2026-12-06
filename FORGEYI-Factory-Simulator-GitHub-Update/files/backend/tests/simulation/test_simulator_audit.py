"""Regression cases for the simulator and optimizer on the same factory inputs."""

import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.simulation.models import Layout
from app.simulation.serializer import parse_layout, serialize_layout
from tests.optimization.test_demand_expansion import settings
from tests.optimization.test_full_scope_workflow import PREFIX, build, operation, post, sink, source, station


def dedicated_lines(rate_a=10, rate_b=0, workers_a=0, workers_b=0):
    return build(
        [station("a", 1, ops=[operation("Prepare", 6, workers_a)], lines=["a"]),
         station("b", 1, ops=[operation("Pack", 6, workers_b)], lines=["b"])],
        [("feed-a", "a"), ("a", "exit-a"), ("feed-b", "b"), ("b", "exit-b")],
        sources=[source("feed-a", rate_a, "a"), source("feed-b", rate_b, "b")],
        sinks=[sink("exit-a", "a"), sink("exit-b", "b")],
        lines=[{"id": "a", "name": "Line A"}, {"id": "b", "name": "Line B"}],
        workers=1,
    )


def test_automatic_feed_covers_residual_from_fixed_feed_on_another_line():
    layout = dedicated_lines()
    config = settings(600)
    with TestClient(app) as client:
        ordinary = post(client, "run", layout, config)
        optimized = post(client, "optimize", layout, config, constraints={})
    assert ordinary["source_raw_rates"]["feed-a"] == 10
    assert 70 <= ordinary["source_raw_rates"]["feed-b"] < 70.14
    assert ordinary["throughput"] == pytest.approx(80, abs=.15)
    assert [line["target_throughput"] for line in ordinary["lines"]] == [10, 70]
    assert optimized["before_metrics"]["source_raw_rates"] == ordinary["source_raw_rates"]
    assert optimized["before_metrics"]["throughput"] == ordinary["throughput"]


def test_unstaffable_operation_does_not_hold_workers_from_a_runnable_line():
    layout = dedicated_lines(rate_a=720, rate_b=60, workers_a=2, workers_b=1)
    with TestClient(app) as client:
        result = post(client, "run", layout, settings(600))
    line_rates = {line["line_id"]: line["throughput"] for line in result["lines"]}
    assert line_rates == {"a": 0, "b": 60}
    assert result["total_operators"] == 1


def test_original_source_mode_still_honors_an_explicit_line_takt():
    layout = dedicated_lines(rate_a=70, rate_b=80)
    layout["source_feed_mode"] = "original"
    layout["lines"][0]["takt_time"] = 40
    with TestClient(app) as client:
        run = post(client, "run", layout, settings(600))
        review = post(client, "optimize", layout, settings(600), constraints={})
    assert run["source_raw_rates"] == {"feed-a": 70, "feed-b": 80}
    assert run["lines"][0]["target_throughput"] == 90
    check = next(row for row in review["demand_checks"] if row["scope"] == "Line A")
    assert check["target_units_per_hour"] == 90
    assert check["attainment"] == "shortfall"


@pytest.mark.parametrize(("source_id", "target_id", "message"), [
    ("a", "labor", "Operator Pool"),
    ("labor", "a", "Operator Pool"),
    ("exit-a", "b", "starts at a Sink"),
    ("b", "feed-a", "ends at a Source"),
])
def test_validate_and_run_reject_impossible_material_connections(source_id, target_id, message):
    layout = dedicated_lines()
    layout["connections"].append({"id": "invalid", "source_id": source_id, "target_id": target_id})
    with TestClient(app) as client:
        check = client.post(f"{PREFIX}/validate", json={"layout": layout})
        simulation = client.post(f"{PREFIX}/run", json={"layout": layout, "config": settings(600)})
    assert check.status_code == 200 and not check.json()["valid"]
    assert any(message in error for error in check.json()["errors"])
    assert simulation.status_code == 422 and message in simulation.json()["detail"]


def test_python_layout_round_trip_keeps_version_four_and_older_feed_semantics():
    model = Layout.model_validate({**dedicated_lines(), "schema_version": 4, "applied_operator_count": 2})
    saved = serialize_layout(model)
    assert parse_layout(saved) == model
    older = json.loads(saved)
    older.pop("source_feed_mode")
    assert parse_layout(json.dumps(older)).source_feed_mode == "original"


def test_legacy_balance_api_conserves_work_and_flags_an_oversized_operation():
    layout = dedicated_lines()
    layout["stations"][0]["operations"][0]["cycle_time"] = 12
    with TestClient(app) as client:
        response = client.post(f"{PREFIX}/balance", json={"layout": layout, "takt_time": 10})
    assert response.status_code == 200
    proposal = response.json()
    assert proposal["best_effort"]
    assert not proposal["applicable"]
    assert sorted(op for row in proposal["workstations"] for op in row["operation_names"]) == ["Pack", "Prepare"]
    assert sum(s["effective_cycle_time"] for s in proposal["workstations"]) == 18

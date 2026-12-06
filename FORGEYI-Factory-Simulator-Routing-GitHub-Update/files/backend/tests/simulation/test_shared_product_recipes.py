from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import Workbook
import pytest

from app.main import app
from app.optimization.service import run_optimize
from app.routers.simulator import OptimizeConstraints
from app.simulation.engine import run_simulation
from app.simulation.models import Layout, SimulationConfig
from app.simulation.time_study import import_time_study

from .test_multiline_e2e import _build_shared_station_layout

RUN_URL = "/api/v1/operations-assistant/simulator/run"


def test_time_study_separates_worker_observations_from_crew_and_pool():
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Line", "Product", "Workstation", "Operation", "Cycle Time", "Order", "Operator", "Crew Size"])
    sheet.append(["A", "Widget", "Shared", "Load", 4, 1, "Rita", None])
    sheet.append(["A", "Widget", "Shared", "Load", 6, 1, "Lee", None])
    sheet.append(["A", "Widget", "Shared", "Form", 18, 2, "Lee", 2])
    sheet.append(["B", "Gadget", "Shared", "Load", 8, 1, "Jess", None])
    sheet.append(["B", "Gadget", "Shared", "Punch", 14, 2, "Pat", 1])
    file = BytesIO()
    workbook.save(file)
    layout = import_time_study([("study.xlsx", file.getvalue())]).layout
    assert [(line.name, line.product) for line in layout.lines] == [("A", "Widget"), ("B", "Gadget")]
    assert layout.time_study_staffing.operation_records == 5
    assert len(layout.time_study_staffing.observed_operator_ids) == 4
    recipes = layout.stations[0].line_operations
    assert [(o.name, o.cycle_time, o.operators_required) for o in recipes[layout.lines[0].id]] == [
        ("Load", 5, 1), ("Form", 18, 2),
    ]
    assert recipes[layout.lines[0].id][0].observed_operator_ids == ["Lee", "Rita"]
    assert [(o.name, o.cycle_time, o.operators_required) for o in recipes[layout.lines[1].id]] == [
        ("Load", 8, 1), ("Punch", 14, 1),
    ]
    with pytest.raises(ValueError, match="available concurrent workforce"):
        run_simulation(layout, SimulationConfig())


@pytest.mark.parametrize("schedule", ["fcfs", "round_robin", "priority"])
def test_shared_schedule_preserves_line_recipes_and_good_sinks(schedule):
    data = _build_shared_station_layout()
    data["stations"][0].update(shared_schedule=schedule, variability=0, line_operations={
        "line-a": [{"name": "Form Widget", "cycle_time": 20, "operators_required": 1}],
        "line-b": [{"name": "Punch Gadget", "cycle_time": 45, "operators_required": 1}],
    })
    data["lines"][0]["target_throughput"] = 40
    data["lines"][1].update(target_throughput=60, priority=1)
    for source in data["sources"]:
        source["arrival_rate"] = 0
    data["applied_operator_count"] = 2
    result = run_simulation(Layout.model_validate(data), SimulationConfig(
        duration_seconds=7500, warmup_seconds=300, target_throughput=100, seed=12345,
    ))
    for line, sink, name, cycle_time, rate in zip(
            result.lines, ("sink-a", "sink-b"), ("Form Widget", "Punch Gadget"), (20, 45), (40, 60)):
        assert set(line.finished_by_sink) == {sink}
        assert line.finished_units == sum(line.finished_by_sink.values())
        assert line.throughput == pytest.approx(rate, abs=1)
        assert line.stations[0].effective_cycle_time == cycle_time
        assert [o.name for o in line.stations[0].operations] == [name]
    assert result.throughput == pytest.approx(100, abs=1)
    assert result.total_operators == 2
    assert result.stations[0].parallel_slots == 2


def test_incompatible_explicit_edge_reports_validation_error():
    data = _build_shared_station_layout()
    data["connections"][1]["line_ids"] = ["line-b"]
    response = TestClient(app).post(RUN_URL, json={"layout": data, "config": {"seed": 12345}})
    assert response.status_code in (400, 422)
    assert "incompatible element" in response.text


def single_step(rate=120, *, ct=40, machine=True, crew=0, reliability=100, travel=0):
    return Layout.model_validate({
        "stations": [{"id": "work", "name": "Work", "x": 100, "y": 0, "has_machine": machine,
                      "cycle_time": ct, "reliability": reliability, "operators_required": crew, "variability": 0}],
        "sources": [{"id": "raw", "name": "Raw", "x": 0, "y": 0, "arrival_rate": rate}],
        "sinks": [{"id": "done", "name": "Done", "x": 200, "y": 0}],
        "connections": [{"id": "first", "source_id": "raw", "target_id": "work"},
                        {"id": "second", "source_id": "work", "target_id": "done", "transport_time": travel}],
    })


def test_reliability_expected_busy_service_rate_and_measured_oee():
    layout = single_step(reliability=90)
    config = SimulationConfig(duration_seconds=86400, warmup_seconds=300, seed=12345)
    result = run_simulation(layout, config)
    # Saturated single machine: (3600 / 40 s) * 0.9 = 81 good units/hour.
    assert result.throughput == pytest.approx(81, abs=2)
    assert result.stations[0].down_pct == pytest.approx(10, abs=2)
    assert result.stations[0].oee == pytest.approx(90, abs=2)


def test_transit_wip_is_counted_once_with_warmup_clipping():
    layout = single_step(60, travel=120, ct=30)
    result = run_simulation(layout, SimulationConfig(duration_seconds=7500, warmup_seconds=300, seed=12345))
    assert result.throughput == 60
    assert result.in_transit_wip == 2
    assert result.stations[0].avg_occupancy == .5
    assert result.wip_total == 2.5
    assert result.avg_lead_time == 150


def test_manual_capacity_expands_without_procurement_when_slot_changes_are_authorized():
    layout = single_step(0, ct=75, machine=False, crew=1)
    layout.applied_operator_count = 1
    config = SimulationConfig(duration_seconds=27000, warmup_seconds=300,
                              target_throughput=80, takt_time=45, seed=12345)
    fixed = run_optimize(layout, OptimizeConstraints(allow_add_machines=False), config)
    assert fixed.demand_checks[0].attainment == "shortfall"
    result = run_optimize(layout, OptimizeConstraints(
        allow_add_machines=False, manual_slot_limit=2, operator_cap=2,
    ), config)
    assert result.proposed_layout is not None
    # Each position and operator supplies 48/h. Both capacities need ceil(80 / 48) = 2.
    assert result.proposed_layout.stations[0].num_machines == 2
    assert result.proposed_layout.applied_operator_count == 2
    assert not result.proposed_layout.stations[0].has_machine
    assert result.demand_checks[0].attainment in ("met", "within_sample_resolution")
    assert run_simulation(result.proposed_layout, config) == result.after_metrics


def test_flow_limits_prevent_applying_a_capacity_change_that_exceeds_the_wip_cap():
    layout = single_step(60, travel=120, ct=30)
    config = SimulationConfig(duration_seconds=7500, warmup_seconds=300, target_throughput=60, seed=12345)
    result = run_optimize(layout, OptimizeConstraints(max_average_wip=2), config)
    assert result.before_metrics.in_transit_wip == 2
    assert result.before_metrics.wip_total == 2.5
    assert result.proposed_layout is None
    assert "exceeds an entered limit" in result.message

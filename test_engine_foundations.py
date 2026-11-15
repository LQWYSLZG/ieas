"""Independent distribution, time-window and isolation checks for roadmap Stage 1."""
import math
import random
import pytest
from pydantic import ValidationError
from fastapi.testclient import TestClient
from app.main import app
from app.simulation.models import Layout, SimulationConfig
from app.simulation.engine import run_simulation

def layout(operations=True):
    return Layout.model_validate({'sources':[{'id':'s','name':'Source','x':0,'y':0,'arrival_rate':100,'variability':.5}],
      'stations':[{'id':'w','name':'Work','x':100,'y':0,'cycle_time':10,'variability':.5,'operators_required':0,
        'operations':[{'name':'Op','cycle_time':10,'min_ct':4,'max_ct':20,'operators_required':0}] if operations else []}],
      'sinks':[{'id':'k','name':'Sink','x':200,'y':0}],
      'connections':[{'id':'a','source_id':'s','target_id':'w'},{'id':'b','source_id':'w','target_id':'k'}]})

def test_triangular_calls_use_valid_parameter_order(monkeypatch):
    original=random.Random.triangular;calls=[]
    def checked(self,low=0.,high=1.,mode=None):
        assert low<=mode<=high, f'invalid triangular parameters: {low}, {high}, {mode}'
        calls.append((low,high,mode));return original(self,low,high,mode)
    monkeypatch.setattr(random.Random,'triangular',checked)
    # Existing code uses module-level bound method; patch that seam as well.
    monkeypatch.setattr(random,'triangular',lambda low=0.,high=1.,mode=None:checked(random.Random(42),low,high,mode))
    for ops in [False,True]:run_simulation(layout(ops),SimulationConfig(duration_seconds=1200,warmup_seconds=100,seed=42))
    assert any(c==(4.,20.,10.) for c in calls)

def test_simulation_does_not_mutate_global_rng():
    before=random.getstate();run_simulation(layout(),SimulationConfig(duration_seconds=300,warmup_seconds=0,seed=73))
    assert random.getstate()==before

def test_repeatable_seed():
    cfg=SimulationConfig(duration_seconds=600,warmup_seconds=100,seed=91)
    assert run_simulation(layout(),cfg).model_dump()==run_simulation(layout(),cfg).model_dump()

@pytest.mark.parametrize('values',[{'duration_seconds':100,'warmup_seconds':100},{'duration_seconds':100,'warmup_seconds':101},{'duration_seconds':float('inf')},{'duration_seconds':float('nan')},{'target_throughput':-1},{'takt_time':-2}])
def test_invalid_observation_window_rejected(values):
    with pytest.raises(ValidationError):SimulationConfig(**values)

def test_api_reports_invalid_window_before_simulation():
    r=TestClient(app).post('/api/v1/operations-assistant/simulator/run',json={'layout':layout().model_dump(),'config':{'duration_seconds':10,'warmup_seconds':10}})
    assert r.status_code==422

def test_operation_sampling_has_triangular_reference_mean(monkeypatch):
    original=random.Random.triangular;samples=[]
    def measured(self,low=0.,high=1.,mode=None):
        result=original(self,low,high,mode)
        if (low,high,mode)==(4.,20.,10.):samples.append(result)
        return result
    monkeypatch.setattr(random.Random,'triangular',measured)
    run_simulation(layout(),SimulationConfig(duration_seconds=100000,warmup_seconds=0,seed=42))
    # Analytic triangular mean=(a+b+c)/3; tolerance >5 standard errors.
    assert len(samples)>2000
    expected=(4+20+10)/3
    variance=(4**2+20**2+10**2-4*20-4*10-20*10)/18
    assert abs(sum(samples)/len(samples)-expected)<5*math.sqrt(variance/len(samples))
    assert min(samples)>=4 and max(samples)<=20


@pytest.mark.parametrize("collection,field", [
    ("sources", "arrival_rate"), ("sources", "x"),
    ("stations", "cycle_time"), ("stations", "setup_time"),
    ("connections", "transport_time"), ("connections", "distance"),
])
@pytest.mark.parametrize("value", [float("inf"), float("-inf"), float("nan")])
def test_layout_rejects_nonfinite_input(collection, field, value):
    payload = layout().model_dump()
    payload[collection][0][field] = value
    with pytest.raises(ValidationError):
        Layout.model_validate(payload)


def test_duplicate_element_ids_rejected_before_engine_execution():
    payload = layout().model_dump()
    payload["stations"].append(dict(payload["stations"][0], name="Duplicate"))
    response = TestClient(app).post(
        "/api/v1/operations-assistant/simulator/run",
        json={"layout": payload, "config": {"duration_seconds": 100, "warmup_seconds": 0}},
    )
    assert response.status_code == 422
    assert "Duplicate element ID" in response.text


def test_cross_type_id_collision_rejected():
    from app.simulation.validator import validate_layout
    model = layout()
    model.sinks[0].id = model.stations[0].id
    assert any("Duplicate element ID" in error for error in validate_layout(model))


def test_deterministic_station_matches_hand_calculated_completions():
    model = layout(False)
    model.sources[0].arrival_rate = 360  # one arrival each 10 seconds, first at t=10
    model.sources[0].variability = 0
    model.stations[0].variability = 0
    result = run_simulation(model, SimulationConfig(duration_seconds=105, warmup_seconds=0, seed=1))
    # Completions at t=20,30,...,100; t=110 lies beyond the horizon.
    assert result.stations[0].throughput == 9
    assert result.throughput == round(9 * 3600 / 105, 1)
    assert result.avg_lead_time == 10


@pytest.mark.parametrize('kind', ['connections', 'lines'])
def test_duplicate_non_element_ids_rejected(kind):
    from app.simulation.validator import validate_layout
    payload = layout().model_dump()
    if kind == 'lines':
        payload[kind] = [{'id': 'L', 'name': 'Line'}, {'id': 'L', 'name': 'Other'}]
    else:
        payload[kind].append(dict(payload[kind][0]))
    expected = 'line' if kind == 'lines' else 'connection'
    assert any(f'Duplicate {expected} ID' in e for e in validate_layout(Layout.model_validate(payload)))


def test_blank_element_id_rejected():
    from app.simulation.validator import validate_layout
    model = layout()
    model.stations[0].id = ' '
    assert any('Empty element ID' in e for e in validate_layout(model))


@pytest.mark.parametrize('field', ['cycle_time', 'min_ct', 'max_ct'])
def test_nested_operation_rejects_infinity(field):
    payload = layout().model_dump()
    payload['stations'][0]['operations'][0][field] = float('inf')
    with pytest.raises(ValidationError):
        Layout.model_validate(payload)

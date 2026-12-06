"""Time-study imports retain source timing unless demand planning is selected."""
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.main import app

SIMULATOR = "/api/v1/operations-assistant/simulator"
CONFIG = {
    "duration_seconds": 3900, "warmup_seconds": 300,
    "target_throughput": 60, "takt_time": 60, "seed": 12345,
}


def import_two_lines(client):
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Line", "Workstation", "Operation", "Cycle Time", "Order", "Operators"])
    sheet.append(["Line A", "Prep", "Fill", 6, 1, 1])
    sheet.append(["Line B", "Pack", "Seal", 7, 2, 1])
    content = BytesIO()
    workbook.save(content)
    response = client.post(f"{SIMULATOR}/import-time-study", files=[
        ("files", ("time-study.xlsx", content.getvalue())),
    ])
    assert response.status_code == 200, response.text
    return {**response.json()["layout"], "applied_operator_count": 4}


def simulate(client, layout):
    response = client.post(f"{SIMULATOR}/run", json={"layout": layout, "config": CONFIG})
    assert response.status_code == 200, response.text
    return response.json()


def test_import_and_optimizer_keep_original_per_source_timing():
    with TestClient(app) as client:
        layout = import_two_lines(client)
        assert layout["source_feed_mode"] == "demand"
        original_layout = {**layout, "source_feed_mode": "original"}
        original = simulate(client, original_layout)
        planned = simulate(client, layout)
        review = client.post(f"{SIMULATOR}/optimize", json={
            "layout": original_layout, "config": CONFIG, "constraints": {},
        })
        assert review.status_code == 200, review.text
        result = review.json()

    assert list(original["source_raw_rates"].values()) == [60, 60]
    assert original["throughput"] == pytest.approx(120, abs=1)
    assert [line["target_throughput"] for line in original["lines"]] == [30, 30]
    assert list(planned["source_raw_rates"].values()) == [30, 30]
    assert planned["throughput"] == pytest.approx(60, abs=1)
    assert [line["target_throughput"] for line in planned["lines"]] == [30, 30]
    assert result["before_metrics"]["source_raw_rates"] == original["source_raw_rates"]
    assert result["before_metrics"]["throughput"] == original["throughput"]


def test_existing_batch_override_retains_its_original_interval():
    with TestClient(app) as client:
        layout = import_two_lines(client)
        feed = layout["sources"][0]
        feed.update(arrival_rate=42, batch_size=3)
        original = simulate(client, {**layout, "source_feed_mode": "original"})
        planned = simulate(client, layout)

    assert original["source_raw_rates"][feed["id"]] == 126
    assert original["lines"][0]["throughput"] == pytest.approx(126, abs=3)
    assert planned["source_raw_rates"][feed["id"]] == 42
    assert planned["lines"][0]["throughput"] == pytest.approx(42, abs=3)

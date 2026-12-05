"""Three-month chronological holdout on the bundled, synthetic matcha sales.

Run with the forecast engine's Python dependencies from the project root.
"""
import csv
from collections import Counter, defaultdict
from pathlib import Path
from runpy import run_path
from statistics import mean

root = Path(__file__).resolve().parents[1]
forecasting = run_path(str(root / "public/supply-engine/engine.py"))["forecasting"]
history = defaultdict(lambda: defaultdict(float))
with (root / "public/examples/matcha/Matcha_Soda_Demand_History.csv").open() as source:
    for row in csv.DictReader(source):
        month = row["Invoice Date"][:7]
        if "2024-11" <= month <= "2026-10":
            history[row["SKU"], row["Location"]][month] += float(row["Quantity"])

calendar = [f"{year}-{month:02d}" for year in range(2024, 2027) for month in range(1, 13)]
model_errors, baseline_errors = [], []
counts = Counter()
for key, monthly in sorted(history.items()):
    first = min(monthly)
    values = [monthly.get(month, 0.) for month in calendar if first <= month <= "2026-10"]
    training, actual = values[:-3], values[-3:]
    result = forecasting({"values": training, "horizon": 3})
    estimates = [step["Forecast units"] for step in result["forecast"]]
    model_errors.append(mean(abs(pred - obs) for pred, obs in zip(estimates, actual)))
    baseline_errors.append(mean(abs(training[-1] - obs) for obs in actual))
    counts[result["model"]] += 1

differences = [a - b for a, b in zip(model_errors, baseline_errors)]
print(f"August–October 2026, {len(history)} SKU/location pairs, units per month")
print(f"Mean absolute error: selected {mean(model_errors):,.2f}, baseline {mean(baseline_errors):,.2f}")
print("Lower / tied / higher error:", sum(d < -1e-6 for d in differences),
      sum(abs(d) <= 1e-6 for d in differences), sum(d > 1e-6 for d in differences))
print("Selected models:", dict(counts))

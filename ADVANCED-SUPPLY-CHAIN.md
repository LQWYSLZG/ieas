# Supply Chain private-preview release

This release is a decision-support preview, not a certification or an autonomous purchasing system. It does not change Render or the GitHub production site.

## Execution and privacy

Workbook parsing runs in a Web Worker. Scientific analysis runs in a separate disposable Pyodide 0.27.7 worker, with pinned NumPy 2.0.2, SciPy 1.14.1, scikit-learn 1.6.1 and statsmodels 0.14.4. The runtime and wheels download from jsDelivr on first use. Uploaded records are passed only between browser threads, never sent to an analytics API. Terminating the worker cancels calculations and discards its Python memory. Workspace datasets remain in page memory for explicit reuse until refresh/clear. Browser-managed software caches are independent of dataset memory. No analytics telemetry was added.

Network dependency: the initial software download requires internet and can be large. A blocked CDN or an unsupported WebAssembly browser produces a recoverable error. No hosted Python service or paid infrastructure is introduced. No absolute guarantee against browser extensions or compromised devices is implied.

## Numerical methods and deliberate changes from 0.25

- ABC: contribution boundary includes the crossing item; a dominant SKU cannot accidentally become B/C. XYZ uses zero-filled calendar months, sample SD / mean. Fewer than two months is unclassified. Health is descriptive demand, not a stock-based obsolescence diagnosis.
- Forecasts: naive, trailing mean, SES, damped Holt trend, seasonal naive, seasonal additive ETS, fixed ARIMA(1,1,1), Croston SBA and TSB are eligible according to training history. All candidates use the same rolling origins and 1–3-month validation horizon. Select on MAE; the final 1–3 months are held back for an independent test. Final forecasts refit the selected model on all history. Failed convergence is disclosed/excluded. No future observations influence model eligibility. No claimed calibrated intervals, exogenous regressors or stockout-censored demand estimation. Prophet/CmdStan, TBATS and XGBoost are not ported into the browser. Their names are not used to market replacement models.
- RFM: same values receive identical percentile-midrank scores. Recency is relative to the dataset's latest valid customer date. Missing invoice IDs fall back to customer/date; warnings explain potential order undercounts. Revenue is used only with complete monetary coverage, otherwise the entire comparison uses quantity. Score is an interpretable 20–100 weighted index, not a churn probability.
- Clustering: log1p plus standard scaling, seeded K-means and GMM across eligible 2–6 groups, DBSCAN at bounded epsilon candidates. Minimum three members/group and 80% assigned coverage; choose silhouette × coverage. Report seed/order agreement; flag silhouette < .25 or agreement < .8 as exploratory. Noise is not forcibly assigned. No claim of external business validity.
- Replenishment: daily mean and sample SD over zero-filled observed days, capped by selected window. Locations are independent. Periodic-review target: mean × (lead + review) + z × sqrt((lead + review) × daily variance + mean² × lead variance). z is normal cycle-service quantile. A separate backorder and inbound balance forms inventory position. Supplier selected explicitly, never silently aggregate quotes or pool warehouses. Order quantity obeys enabled MOQ, integer pack and capacity constraints. Unit Cost is separate from selling price.
- Budget allocation: SciPy/HiGHS mixed-integer programming with integer pack counts and binary order activation, limited by one shared purchase budget. Objective: priority-weighted fraction of desired packs. Priority increases for low stock coverage; it is a heuristic business preference, not a proven economic objective. 15-second solver limit, 0.1% relative gap. Validate integrality, bounds, MOQ and cost after solving. An incumbent is labeled feasible/time-limited when appropriate.
- Projection: this purchase decision plus one aggregate dated inbound receipt per item/location; mean daily consumption; negative inventory carries as backorders. No hidden future orders are implied by the current budget. Day 1 receives zero-day lead-time orders, explicitly a conservative daily-bucket convention.
- Safety portfolio: minimum annual buffer holding cost under an approximate demand-weighted fill-rate constraint using normal loss expected shortage / review-cycle quantity. SLSQP must converge and pass constraint checks after rounding upward. It is a what-if analysis, not automatically applied. Portfolio fill can mask lower service on individual items; output includes individual approximate fill. Independent stationary normal demand assumptions must be reviewed for intermittent/seasonal series.

## Input contract

Demand: Item Name, Quantity; Excel date cells or ISO YYYY-MM-DD for time-based analysis. Invoice Number, Customer Name, Warehouse, Unit Price / Revenue enable additional analyses. All data must use consistent SKU units and one currency. Returns are excluded, not netted. Exact repeated invoice lines are deduplicated; a genuine identical invoice line may require an upstream unique line ID (not supported yet).

Stock: Item Name, Current Stock, Warehouse matching demand. Optional Supplier, Lead Time (days), Unit Cost, MOQ, Pack Size, Supplier Capacity, Lead Time SD, On Order, Backorders, Inbound Due Days. One stock/inbound snapshot per SKU/location, consistently repeated across quotes. Conflicting balances block ordering. Inbound due days are relative to latest demand date. Multiple separately dated purchase orders, BOM/MRP, interwarehouse transfers, multi-currency conversion, and multi-supplier split optimization are not supported in this release.

Limits: 20 MB/file, 30 MB/batch, 10 files, 100,000 rows/sheet, 200,000 demand rows; history limited to 20 years; forecast 8–240 months and 1–24 future months; clustering 12–10,000 customers; plan 500 SKU/location combinations, safety optimization 200. Parsing cancels after one minute; analysis after five minutes. Mobile memory/performance may require smaller files.

## Reproducible checks

- `npm test`: original regression suite plus supply input tests.
- `npm run build`: TypeScript and production bundling.
- `node scripts/test-supply-engine.cjs /path/to/pyodide-0.27.7/full`: Python assertions in the shipped WebAssembly runtime, including independent tiny-knapsack enumeration, balance conservation, no selection leakage, reproducibility, service constraint and edge cases.
- Browser workflows: import sample, run forecast and compare holdout, run cluster, generate constrained plan, cancel and rerun, navigate back, export.

Review representative operational datasets and measured outcomes before production decisions. Unit tests do not establish enterprise certification, performance on every browser, or future predictive accuracy.

## Verification record — 2026-11-06

168 frontend tests and 21 numerical tests in Pyodide passed. TypeScript / Vite production build passed. Browser checks completed for workbook import, forecast selection and held-out results, customer clustering, supplier selection, optional MOQ/pack/lead variation, a 1,500-currency-unit mixed-integer budget, safety-stock portfolio, cancellation, and Excel download. Export was reopened with SheetJS: six purchase lines and exactly 1,500 total numeric cost. Existing homepage warm-up regression remains passing. No production Render changes were made. Mobile device execution and representative customer operational data have not been validated.

References: [Pyodide](https://pyodide.org/en/stable/usage/packages-in-pyodide.html), [SciPy MILP](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html), [statsmodels exponential smoothing](https://www.statsmodels.org/stable/examples/notebooks/generated/exponential_smoothing.html), [scikit-learn clustering](https://scikit-learn.org/stable/modules/clustering.html).

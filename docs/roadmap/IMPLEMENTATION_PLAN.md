# FORGEYI implementation and validation plan

## Baselines and preservation

GitHub `LQWYSLZG/ieas` main: `385bab93374af19837e84ca2689d85d5bcb9e88b` (verified again during this continuation).
Recovered private preview: `501a1f85b5ee4e80cc08dbeb850358560cd5e2ca`, published version 14.
These are different source trees: GitHub Inventory contains five noninteractive cards; preview Inventory has three working workspaces with browser-local spreadsheet parsing and optional Python forecasting, clustering and optimization. Do not replace the latter with placeholder tools. Uncommitted preview Trust Center changes seen earlier were removed by workspace maintenance; they are NOT part of the recovered published source.

Preserve React/TypeScript/Vite, FastAPI/SimPy and existing optimizer, GitHub Pages `/ieas/` base, Render warm-up, gold suite / green Inventory / blue Operations themes, app-level BACK and framed arrow tool return. Keep optional advanced analytics optional. No new paid services, databases, telemetry, automatic purchases, or silent cross-app data transfers.

Inventory computation remains in browser memory; runtime library downloads are separate from user data. Factory simulation sends inputs to the backend. Audit actual solver temporary files, logging and cleanup before making blanket no-storage claims. Source review cannot establish hosted log retention.

## Audit findings

| Finding | Evidence | Action / status |
| --- | --- | --- |
| Wrong triangular argument order | Four sampling sites passed `(low, mode, high)` to Python's `(low, high, mode)` function | Fixed using named arguments; parameter contract and reference-mean tests |
| Global random state mutation | `random.seed` used per simulation | Run-local generator; reproducibility and global-state isolation tests |
| Invalid measurement windows | Warm-up could reach/exceed duration; nonfinite duration accepted | Reject before simulation; model and API tests |
| Nonfinite physical inputs | Positive infinity accepted for arrival rate, cycle time, setup and transport; nonfinite coordinates accepted | Finite input base model; parameterized regression checks |
| Resource identity collisions | Engine resource maps indexed by IDs; validator did not reject duplicates | Reject blank/duplicate element, connection and line IDs before execution |
| Simplified reliability | Breakdown probability checked per unit; repair duration is half effective cycle time | Not an MTBF/MTTR model; require explicit assumptions in future validation UI |
| Approximate KPIs | OEE uses configured reliability; bottleneck heuristics and shared-line attribution need independent benchmarks | Do not present these as calibrated observed factory KPIs |
| Resource exposure | Synchronous CPU work inside async API routes; no comprehensive experiment budget | Bound layouts, horizons and replications before experiment API release |
| Inventory source divergence | Working tools only in preview | Port with path/dependency/worker parity checks, preserving existing functionality |
| Incomplete import traceability | Published parser has aggregate skipped count without complete row-level lineage | Trust Center must precede new recommendations |
| Build-only release | Pages workflow lacked test gates | Add backend tests and frontend tests before deployment; PR checks too |

## Stages and acceptance gates

1. **Foundations (current):** reproduce numerical/input defects, fix with bounded changes, run existing regressions, establish CI. Independent deterministic reference: arrivals every 10 s, first arrival at 10 s, service 10 s, horizon 105 s => 9 completions, 308.6 units/h, 10 s lead time. Seed reproducibility is not proof of valid paired experimental streams.
2. **Data Readiness & Trust Center:** recover/port published Inventory first. Add file/sheet/row provenance, exact accepted/excluded count reconciliation, explicit duplicate policy with invoice line IDs, column mapping, source hashes, unit/currency metadata, history gaps, freshness, warehouse matching, tool-specific eligibility and export. Test ambiguous dates/columns, legitimate repeated lines, conflicting IDs, stock-only keys, missing balances, cancellation and replacement uploads. Never equate missing stock with zero or infer unit/FX conversions.
3. **Inventory Risk & Action Center:** explainable shortage, excess, slow-moving, late inbound and data-gap exceptions. Show source evidence, thresholds, assumptions and a proposed human action. Validate timeline and financial calculations with hand-worked fixtures; no invented savings/probabilities. Benchmark existing forecasting/replenishment before extending.
4. **Supply Disruption Simulator:** baseline vs delay/outage, demand changes and feasible recovery options. Version dated PO, supplier, MOQ/pack and capacity inputs. Test unchanged-scenario identity, inventory conservation, receipt timing, constrained allocation and simple monotonic cases. No automatic ordering.
5. **Simulation Validation & Experiment Engine:** known-answer layouts, assumptions, configurable seeds, bounded independent replications, confidence intervals, paired comparisons, sensitivity and observed-data calibration. Test capacity/conservation, window boundaries, sampling moments and interval behavior. Enforce compute limits before exposing to Render.
6. **Shift Performance & Downtime Analyzer:** local import, interval clipping/overlap resolution, scheduled/planned/operating time, availability/performance/quality and loss Pareto. Test overnight shifts, timezone/DST, overlapping reasons and zero denominators. Do not claim standards certification.
7. **Shared material/capacity feasibility:** explicit user-selected BOM, stock snapshot, demand horizon, routing and calendars. Test dimensional consistency, shared-material allocation, yield/scrap and capacity/material conservation. Explain infeasibility and prohibit silent dataset joining.
8. **Release qualification:** algorithm, worker/API integration, regression, privacy and responsive/accessibility UI tests; upload-to-export demos and interrupted/cold-start paths. Label synthetic fixtures. Calibrate against consented real data before commercial reliability claims.

## Release boundaries

Use reviewable branches and small tested changes. No live backend update has been performed by this foundations work. A private static preview cannot deploy Python backend fixes. Future UI work must include browser QA; this backend-only change does not establish end-to-end UI correctness. Validate privacy based on actual requests and storage, not on footer wording.

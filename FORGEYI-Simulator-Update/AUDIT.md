# FORGEYI Factory Floor Simulator audit

**Review branch** `forgeyi/optimizer-fixed-demand-review`  
**Production reference** `f0fc5e70ad3069a707e212e3643be8fa0cb8ded6`  
**Review commit** `5f75bd06c9994ab4fc58f630d238c017b373e96a`

The audit used the full-scope recovery plan as the product specification, including its A–P acceptance matrix and the subsequent demand-expansion requirements. The original academic handoff guided the serial formulation and research checks. All edits are on the local review branch. Production publication requires review.

## Reproduced issues and verified corrections

| Issue | Corrected behavior | What the test showed |
| --- | --- | --- |
| A demand shortfall blocked safe fixed-demand savings. | A proposal can save resources while the shortfall remains if it preserves the measured throughput of the factory and its lines. Candidates that reduce shortfall remain the priority. | With a fixed target of 80/hr, Apply reduced two machines and two operators to one of each. Output stayed at 60/hr, and the review retained the 20/hr shortfall. |
| When one line had a fixed feed and another used automatic feed, the remaining target could be split with a line that could not raise its feed. | Credit the estimated fixed supply on lines without explicit targets. Assign the outstanding demand to lines with automatic sources. Preserve explicit line targets and overrides. | With a fixed 10/hr feed and an 80/hr factory target, measured output rose from 50.0 to 80.1/hr. Run and Optimize agreed on baseline feed and throughput. |
| An operation requiring more crew than the facility supplied could reserve the entire pool and stall unrelated lines. | The impossible crew request waits without taking available workers. | With one shared worker, the line needing two stayed at 0/hr. The independent line needing one recovered from 0 to 60/hr. |
| Material-flow validation accepted pool connections and connections in the wrong direction at sources and sinks. | Validate and Run reject those edges with messages that identify the invalid connection. | Both endpoints rejected inbound and outbound pool links, an outgoing sink link, and an incoming source link. |
| The Python serializer rejected its own version-4 saved layout. | The Python reader handles schema 2, 3, and 4. A saved file without a feed setting restores the original feed semantics. | Version-4 round-trip preserved the line definitions, source feed mode, and applied worker count. |
| Original Source Rates honored explicit arrival inputs but overlooked a line configured only by its own takt. | A line-specific takt sets the finished-output target when the line lacks an explicit throughput target, while original source arrival timing is preserved. | With 40-second line takt and 70/hr source rate, Run and Optimize report a 90/hr target and a shortfall for that line. |
| The same search message hid distinct stopping conditions. | The review distinguishes candidate count, search time, simulation budget, and serial solver unavailability when those conditions are reported to the search layer. | An injected zero-candidate budget returned the precise cutoff with no proposal. |

## Feature coverage

| Feature | Evidence in this review |
| --- | --- |
| Suite and Manufacturing Operations entry, toolbox, and setup | Opened Manufacturing Operations from the suite in Chromium. Ran the canvas with a synthetic station, used **Fit**, observed the missing-source feedback, and checked Restart cancellation and confirmation. Navigation, canvas operations, element properties, palette, editor/state behavior and workspace lifecycle also ran in the frontend suite. |
| Workbook import and source feed | Actual multipart Excel imports ran through the API. Five existing workbooks and one saved layout replayed at 400 and 600 units/day with three seeds each. All 36 replays matched the earlier engine for fields present in the earlier result model. Browser verification used a preloaded imported multi-line fixture. |
| Model validation, transport, buffers and topology | API and engine tests covered finite numeric fields, duplicate IDs, invalid material links, time windows, serial flow, multiple sources and sinks, buffers and transport, alternative routes, synchronized split-and-merge, dedicated lines, and shared workstations. |
| Labor, machine and process behaviors | Verified shared-pool constraints, insufficient crews, manual processing slots, automated and mixed operations, flat-cycle stations, batch timing, scrap, setup, availability, bounded source estimation, and shared-station FCFS, priority, and round-robin policies. |
| Results, recommendations and charts | Compared factory and line output, WIP, utilization, lead time and operator fields in the engine replay. In Chromium opened the results and root-cause dialog, expanded the factory rollup, and closed the modal with Escape. The results, recommendation charts and root-cause tests also passed. |
| Stable and increased demand | All three resource focuses returned real staffing and machine trade-offs on the existing fixture. Tested unchanged demand above and below target and the 400→600 demand-increase matrix. The mixed-factory fixture still rose from 72.0 to 80.1/hr with one added machine and worker. |
| Optimization guardrails | Cases include explicit operation locks, within-station order and serial precedence, incompatible route assignments, global and per-station limits, prohibited machine additions, utilization, per-line throughput, time-limited search, and an unknown optimality gap. |
| Review, Discard, Apply and rerun | All 26 React-to-FastAPI workflows passed. In Chromium, the multi-line workbook proposal reduced the shared pool from 19 to 4 with nine machines. Discard closed the review, then a fresh proposal was applied and the repeat run displayed 107/hr. The tests verify replayed resources and topology against the corresponding request and result. |
| Saved-layout and retained APIs | Frontend save/load, floor-plan uploader, and reducer behavior passed component tests. Python layout round-trip, and the `/validate` and legacy `/balance` endpoints were exercised directly. The separate save/load, floor-plan and legacy line-balancer panels already had no entry point on the reference simulator page. Their component or API evidence is distinct from a live browser workflow. |
| A–D research formulations | Reran the 10 bundled instances across variants A–D. All 40 MIP runs returned optimal status. LP bounds, integer objectives, bounds and reported gaps matched the previous benchmark for every row. |

## Verification boundaries

The results describe tested models, files and controls. The optimizer searches a bounded set of configurations and can still miss a feasible improvement. Interstation task moves remain limited to eligible, explicitly released tasks on the supported serial route. General networks support simulation-validated resource recommendations with their current routing, equipment and operation placement. The three paired seeds are limited simulation evidence for the tested cases. The user's exact failing workbook and settings were unavailable, and the reviewed commit has not been run on production Render.

## Reproduce

From the review worktree, with backend and frontend dependencies already installed:

```bash
(cd backend && python -m pytest -q)
(cd frontend && npm test && npm run build)
(cd backend && python -m tests.optimization.test_full_scope_workflow) > /tmp/forgeyi-audit-cases.json
(cd backend && python -m tests.optimization.test_demand_expansion) > /tmp/forgeyi-audit-demand.json
python -m uvicorn --app-dir backend app.main:app --host 127.0.0.1 --port 8000
```

With the local API running in that terminal, open a second terminal:

```bash
cd frontend
FORGEYI_E2E_API=http://127.0.0.1:8000 \
FORGEYI_E2E_FIXTURES=/tmp/forgeyi-audit-cases.json \
FORGEYI_E2E_DEMAND=/tmp/forgeyi-audit-demand.json \
FORGEYI_E2E_TRACE_DIR=/tmp/forgeyi-audit-traces \
npm test -- FullScopeWorkflow.test.jsx
```

Academic benchmark, from the repository root:

```bash
python experiments/optimization_study/run_experiments.py \
  --directory experiments/optimization_study/data \
  --output /tmp/forgeyi-simulator-audit-academic --limit 20
```

Recorded totals were **151 backend tests**, **309 regular frontend tests**, **26 React-to-FastAPI workflows**, and a successful production frontend build. The normal frontend test command skips the opt-in workflow file, which was run separately with the generated fixtures and live API.

## Release review

[Private preview fixture launcher](http://127.0.0.1:4173/.full-scope-preview/index.html)

The pending changes consist of the fixed-demand commit `28ecaee` and the audit corrections in `5f75bd0`. If a subsequently approved rollout needs rollback, revert the rollout on the release branch and redeploy the resulting commit to both GitHub Pages and Render. The pre-review production source is identified above.

### Changed files

- `backend/app/optimization/resource_search.py`
- `backend/app/simulation/demand.py`
- `backend/app/simulation/engine.py`
- `backend/app/simulation/serializer.py`
- `backend/app/simulation/validator.py`
- `backend/tests/optimization/test_demand_expansion.py`
- `backend/tests/optimization/test_full_scope_workflow.py`
- `backend/tests/simulation/test_simulator_audit.py`
- `frontend/src/pages/operations-assistant/factory-simulator/components/FullScopeWorkflow.test.jsx`

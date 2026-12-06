# FORGEYI Auto Optimization recovery

The review branch is `forgeyi/auto-opt-full-scope`. Its parent is the December 5 public release `0694769e2ec76d23e6a92dff2eaa3d1adf513737`. The hosted private Site's latest source is v68, `fbe14d24ed7a30c9ea05e620f6bf04d0847e7687`. The public parent includes that interface, the December 5 solver, and Pages packaging. The recovery branch starts there. The subsequent controls-only patch is excluded.

## Confirmed causes and corrections

| Released behavior | Correction | Evidence |
| --- | --- | --- |
| Everything was routed through the automated serial MILP | Dispatch to simulation-based resource search for any valid network with evaluable demand or arrival rates. Also generate strong MILP candidates on supported serial routes. | Cases A–J and O returned verified, applicable proposals through the API and the actual React workflow. |
| Two focus buttons were disabled and the underlying solver could only vary machines | Bind the three choices to labor and physical machine weights of 1:1, 3:1 and 1:3. Use one score to compare resource candidates. | On the same target-60 trade-off case, operators and balanced find one worker with three machines. The machine focus finds two workers with two machines. |
| A station-level operator adjustment could disappear on the next run | Store the simulated global workforce on the applied layout and send it on later requests. Apply performs one layout update. | Discard reproduced the original request exactly. Manual and automated cases navigated away and back after Apply. The next requests and simulator responses had the verified workforce and counts. |
| A serial station rank is unsafe across alternative routes, multiple products or shared work | Fix task stations in the general model. Check explicit interstation precedence through route dominance and compatible line membership. Stable topological order applies within each station. | Dedicated-line precedence and locking conflicts yield a clear rejection without a proposal. Branch, merge and shared schedule fixtures conserve the graph. |
| Flat stations were rejected, and manual parallel processing slots could be mistaken for physical machines | Flat fallback executes exactly as it does in the simulator. Count machines only at equipped stations. Review labels manual slots separately. | Cases B and D run, optimize, apply and run again without adding synthetic tasks or counting manual slots as equipment. |
| Single paired run and a plant-wide number could hide unstable results or a line-specific loss | Screen three seed pairs at the facility and line levels. Check observed duty and availability. No global gap on resource search. | Shared dispatch cases, exact per-line replay assertions, fan-out contention, hard caps and limit injection tests. |
| Finite observation windows could make an exactly paced line appear fractionally below target | Allow at most one completion plus reporting rounding, capped at 1% of the target. Keep the independent 99.5% baseline bound. | The 8-hour React and browser exercises for dedicated and shared lines now return verified proposals. |
| Previous proposal could remain visible after changing submitted settings | Clear the proposal when committed settings change. Suspend the settings only during the run. | Changed the focus and ran all three in the same browser without reopening the simulator. No layout is written until Apply. |

## General model and exact implemented decision rules

For each existing workstation, choose integer slots $1 <= m_s <= U_s$. Let $H$ be equipped stations. Physical machines total $M = sum(m_s for s in H)$. At manual stations, $m_s$ is parallel processing capacity in the simulator. The optional machine cap enforces $M <= K_M$. The per-station machine cap and no-add flag apply to equipped stations. The search tries finite reductions and, on unmet demand, bounded increases.

The integer $P$ is the simultaneous capacity of the shared labor resource. With fixed per-operation workforce requirements $r_i$, the hard lower bound is $P >= max(r_i)$ and the optional upper bound is $P <= K_P$. Flat cycle-time stations use their native fallback requirements. Total caps of zero retain the legacy no-limit sentinel. A per-station cap of zero makes an equipped station infeasible. A cap-violating baseline is excluded from final recommendations.

With known mixes and fixed routes, station workload in seconds/hour is the sum across lines of (units/hour × visits/unit × processing seconds/visit). Its capacity bound is 3600 × utilization ceiling × availability × slots. Across operations, labor workload is the sum of (executions/hour × seconds/execution × workers), bounded by 3600 × labor utilization ceiling × shared workers. Those aggregate inequalities cannot certify throughput. The general model uses the existing simulator's actual work, timing and dynamic visits. It compares observed busy and downtime shares per station. The positive excess of busy share over utilization ceiling × uptime may not rise more than 0.15 percentage points from the baseline.

On every paired run, factory and individual line rates must each retain at least 99.5% of their baseline value. Where a baseline meets a configured target, the candidate must maintain it within one completion plus reporting precision, capped at 1% of the target. Explicit facility and line targets are evaluated separately. An available takt supplies a target where a corresponding throughput rate is absent. For each positive target, divide the unmet rate (after that precision allowance) by the target. Add across facility and explicit line goals, and average across running seeds. A compliant but under-target baseline requires strict improvement in that shortfall score. The next objective is $c_P P + c_M M$, followed by fewer task moves and smaller slot changes. The three weights are 1:1, 3:1 and 1:3. These are relative weights on counts.

The paired samples use seeds 12345, 17291 and 24107. One pair is displayed as the detailed before/after comparison. Budget: 32 candidate vectors, 45 seconds for the interactive backend search, 400,000 simulator events per optimization run, and up to 15 seconds devoted to CBC. The browser waits up to 60 seconds. A simulated search candidate has a null gap. The existing response status `feasible_timeout` is retained for compatibility and the additive `verification=resource_search` tells the UI to display a bounded verified candidate instead of claiming a time-limit result or an MILP proof. If the search returns nothing verified, the layout is unchanged. Topology, split choices, shared priorities, buffers and transport use the original engine for every evaluation.

## Strong serial subproblem and research

At each permitted destination $s$ for task $i$, $x_{is}$ is a binary assignment indicator. Let $a_i$ denote the original station. Each task is assigned exactly once. Every existing station must remain nonempty. For work content $t_i$, takt $T$, availability $\rho_s$, and utilization ceiling $u$, workstation workload must obey

$$
\sum_i t_i x_{is} \le u\rho_s Tm_s.
$$

Machine counts are integer and obey the same optional local/global caps and no-add permission. A lock fixes a task to one station. Releasing a station lock authorizes eligible serial transfers. Older callers omitting the locks field keep their task assignments by default. For each precedence arc $i \to j$ and each station prefix ending at $k$ before the last station, Variant B imposes

$$
\sum_{s\le k}x_{js} \le \sum_{s\le k}x_{is}.
$$

CBC minimizes $(n+1)\sum_s m_s+\sum_i\sum_{s\ne a_i}x_{is}$. One machine dominates all possible task moves. The weighted product model has this same machine subproblem when the route is fully automated and the machine weight is positive. Workforce is handled independently by the shared-pool path. Placement and capacity are rechecked independently before simulation. The bound applies to the deterministic subproblem.

Variants C and D retain pair/triple covers: when the sum of task times in a subset $Q$ exceeds the maximum permitted capacity of station $s$, enforce $\sum_{i\in Q} x_{is} \le |Q|-1$. D retains its verified warm start. The A–D source, input data and prior evidence are intact.

## Shared workforce and rollback

Supply precedence is explicit request configuration, applied layout workforce, the sum of explicit pool counts, then the simulator's implied fallback. The frontend's normal Run request sends the applied layout with no config override. Pool count additions/updates/deletions clear the saved override. The original pool definitions and individual per-task worker needs stay intact. Review reports the executed simulator pool before and after. Applied workforce persists across route navigation and saved layout serialization. The API's intentional explicit `config.operator_count` remains available to external callers. When replaying a proposal, omit the old explicit count or supply the selected count.

The review branch and packaged preview are independent of production. To get the original released source, check out `0694769e2ec76d23e6a92dff2eaa3d1adf513737` in a separate worktree. If a later user-approved release needs rollback, revert the recovery commit on the release branch and deploy the revert to both Pages and Render.

## Reproduce the tests

Use Python 3.11/3.12 and Node 24. Install pinned backend dependencies and `npm ci` under frontend. From the repository root:

```sh
(cd backend && python -m pytest -q -s)
(cd frontend && npm test && npm run build)
(cd backend && python -m tests.optimization.test_full_scope_workflow > /tmp/forgeyi-cases.json)
python -m uvicorn --app-dir backend app.main:app --host 127.0.0.1 --port 8000
```

With the local API running, in a second terminal:

```sh
cd frontend
FORGEYI_E2E_API=http://127.0.0.1:8000 FORGEYI_E2E_FIXTURES=/tmp/forgeyi-cases.json \
FORGEYI_E2E_TRACE_DIR=/tmp/forgeyi-traces npm test -- FullScopeWorkflow.test.jsx
```

The React integration exercises the real workflow and API. It replaces the Konva canvas only for jsdom and pins the normal Run request seed at the test's HTTP transport for reproducibility. The private Chromium browser exercises the regular canvas and its ordinary, unseeded Run requests. The API tests print the measured one-hour outputs. The integration trace has the eight-hour fitted cases and original requests, including both Optimize requests and before/after Run payloads. The UI build has the existing large bundled chunk advisory.

To check the academic study independently:

```sh
python experiments/optimization_study/run_experiments.py \
  --directory experiments/optimization_study/data \
  --output /tmp/forgeyi-recovery-study --limit 20
```

## Acceptance matrix

The table reports the seed-12345 eight-hour React/API replay. Each row includes Discard, re-Optimize, Apply and the second measured simulation. The unseeded browser independently exercised the scenario launcher, canvas and review controls. The API responses use physical machine counts only at equipped stations.

| Case | Focus | Units/hour before → after Apply | Workers before → after Apply | Station slots before → after | Result |
| --- | --- | ---: | ---: | --- | --- |
| A. Automated serial | Balance both | 60.0 → 60.0 | 0 → 0 | 2, 1 → 1, 1 | Pass · MILP optimal, screened |
| B. Manual serial | Balance both | 60.0 → 60.0 | 4 → 1 | 2, 2 → 2, 2 | Pass · Verified search |
| C. Hybrid serial | Balance both | 60.0 → 60.0 | 4 → 1 | 2, 2 → 1, 1 | Pass · Verified search |
| D. Flat cycle times | Balance both | 60.0 → 60.0 | 4 → 1 | 2, 2 → 1, 1 | Pass · Verified search |
| E. Either split | Balance both | 60.0 → 60.0 | 4 → 1 | 2, 2, 2 → 1, 1, 1 | Pass · Verified search |
| F. All split and merge | Balance both | 60.0 → 59.9 | 4 → 1 | 2, 2, 2, 2 → 1, 1, 1, 1 | Pass · Verified search |
| G. Dedicated lines | Balance both | 59.9 → 59.9 | 4 → 1 | 2, 2 → 1, 1 | Pass · Verified search |
| H. Shared FCFS | Balance both | 59.9 → 59.9 | 4 → 1 | 2, 2, 2 → 1, 1, 1 | Pass · Verified search |
| I-priority. Shared priority | Balance both | 59.9 → 59.9 | 4 → 1 | 2, 2, 2 → 1, 1, 1 | Pass · Verified search |
| I-round-robin. Shared round-robin | Balance both | 59.9 → 59.9 | 4 → 1 | 2, 2, 2 → 1, 1, 1 | Pass · Verified search |
| J. Multiple sources/sinks, buffer, transport | Balance both | 59.9 → 59.9 | 4 → 1 | 2, 2 → 1, 1 | Pass · Verified search |
| L. Objective trade-off | Balance both | 60.1 → 60.1 | 4 → 1 | 2, 2 → 2, 1 | Pass · Verified search |
| L. Objective trade-off | Fewer machines | 60.1 → 60.0 | 4 → 2 | 2, 2 → 1, 1 | Pass · Verified search |
| L. Objective trade-off | Fewer operators | 60.1 → 60.1 | 4 → 1 | 2, 2 → 2, 1 | Pass · Verified search |
| O. Variability, reliability, scrap, setup and batches under caps | Balance both | 72.3 → 72.3 | 4 → 1 | 2, 2 → 1, 1 | Pass · Verified search |

| Case | Result | Evidence |
| --- | --- | --- |
| K. Locks, ordering and caps | Pass | Stable same-station ordering, exact global/per-station limits, impossible labor cap, cyclic and unknown precedence, and incompatible complex-route locks. |
| M. Apply/Discard and route persistence | Pass | 15 React-to-FastAPI replays. Original request after Discard. Automated and manual cases retained committed counts after the route unmounted and remounted. |
| N. Search cutoff and proof | Pass | Injected cutoff, missing or invalid CBC incumbent and unknown gap. A branch-parallel workforce cap reproduced service failure and emitted no proposal. |
| P. Unrelated simulation and suite operations | Regression pass, browser coverage limited | 308 regular frontend tests, 124 backend tests, production TypeScript/Vite build. Normal private browser canvas, settings, results, recommendations, review and rerun exercised. No exhaustive visual or production Render release check on this branch. |

The one-hour under-demand fixture increased measured throughput from 39.6 to 60.0 units/hour. The academic rerun solved forty integer models and forty corresponding LP relaxations across ten bundled synthetic inputs. Original external-instance results and inputs policy remain in the unchanged benchmark documents.

## Boundaries of verification

No task moves between stations on manual, hybrid, flat, branch, merge, or multi-line/shared layouts are proposed. Their workforce and slot search remains active. Task transfers require route and equipment compatibility and a user authorization in the serial model. The current schema has no rich equipment or skills matrix. Dispatch scheduling rules are preserved and are not decision variables. Limits and three synthetic seed pairs do not establish statistical noninferiority or a real site's performance. The bounded search may miss feasible improvements on large or highly variable networks. Production-style Render cold-start, real factory datasets, and exhaustive independent browser checks of unrelated suite screens were outside the local test. Shared preview reaches the Python backend from the same private origin.

## Demand-increase extension

The demand-increase acceptance matrix and the updated feed, capacity and service rules are in [DEMAND_EXPANSION_VERIFICATION.md](DEMAND_EXPANSION_VERIFICATION.md). The extension replaces the earlier 32-vector budget with a 64-vector budget and adds explicit demand results to the same review flow. The measurements above are the earlier full-scope regression fixtures. The demand-change results use one eight-hour shift and a 30-minute break.

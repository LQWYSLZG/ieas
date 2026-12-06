# Demand-increase planning verification

## Design and formulation

For daily demand $D$, shifts per day $j$, scheduled shift seconds $h$, and break seconds $b$, productive seconds per day are $N=j(h-b)$. The finished-good rate is $Q=3600D/N$ and takt is $T=N/D$. A run uses one productive shift as its observation horizon. In this test, $N=27,000$ seconds. The 400-to-600 change raises $Q$ from $53.33$ to $80$ good units/hour and changes takt from $67.5$ to $45$ seconds. The two endpoints receive the same layout, target, takt, and run duration. A scenario or layout edit invalidates old proposals.

A configured line target is an independent service requirement. The remaining factory demand is apportioned once among source-bearing lines without explicit demand. When every line has an explicit target and their sum is below the factory target, any additional automatic feed is apportioned to lines with automatic sources. Explicit line commitments remain the service minima. When the inputs provide no mix, splitting the remaining requirement equally is a documented assumption.

Within a line, an explicit source rate $a_s$ is raw units/hour. Its estimated contribution is $a_s y_s$, where $y_s$ is the estimated quality yield. Divide the residual good demand among the line's automatic sources. For a source assigned $g_s$ good units/hour, automatic raw feed before batch rounding is

$$
a_s = \frac{g_s + 2\sqrt{g_s(1-y_s)/H}}{\max(y_s,0.02)}
$$

Here $H$ is the observed hours after warmup. The square-root term is a planning allowance for scrap, and carries no coverage guarantee. For a serial route, $y_s$ is the product of its station yields. For complex routes, the planner uses the product of yields of distinct reachable stations, including possible alternatives. This intentionally errs toward supplying more in uncertain routes. The actual simulator decides routing, contention, and how many units are finished. Automatic feed rounds up to whole batches for the observation interval, with a bounded 20,000 raw units/hour allowance per source when there is a configured demand. The engine schedules $a_s/b_s$ batch events/hour for batch size $b_s$. Positive overrides retain the entered value. Earlier builds accidentally multiplied positive overrides by batch size. If a model relied on the old event-rate behavior with batches, translate its old event rate to raw units/hour by multiplying by batch size.

For each candidate, the existing discrete-event engine runs three paired seeds at the new input. Each line and the factory total retain baseline throughput within the documented 0.5% sampling allowance. A target within one completed unit of the point estimate has its own review status. The review marks a scope as met when its measured rate reached target in every screened run.

For an under-demand factory, candidates rank first by aggregate normalized shortfall across the screened factory and line targets, then by the number of targets still short at measurement resolution. Resource preferences, task moves and slot changes break ties. The three balances remain 1:1, 3:1 and 1:3 for shared workers and physical machines. Labor and physical equipment can increase, and manual parallel slots remain processing capacity rather than equipment. Eligible, explicitly released serial tasks can rebalance using the cumulative-precedence MILP. General capacity alternatives retain the fixed network topology. A target-meeting plan or savings proposal retains the headroom protection. A validated best-effort plan may use more of the current headroom while still undershooting demand. The review explicitly flags any such utilization trade-off and the remaining shortfall. Machine and staffing caps remain hard in both cases.

The search evaluates up to 64 resource vectors within a 45-second interactive deadline, using the existing per-replication event budget and a capped CBC solve. Unless explicit restrictions apply first, it can probe up to 16 additional slots per station and 32 extra workers above the starting staffing level or minimum operation crew, whichever is larger. The search probes individual changes, coordinated changes, larger bounded increases and reductions from verified candidates. It returns the least-cost validated alternatives it found subject to the service ranking. Only the serial subproblem produces a formal MILP bound. Three seeds establish the reported simulation evidence for these cases.

## Acceptance matrix

All rows use one eight-hour shift with a 30-minute break. Throughput is good units/hour. The two middle rate columns compare the unchanged factory under the old and new demand. The last rate is a fresh Run Simulation after Apply ran at the new demand.

| Fixture | At 400/day | Current at 600/day | After Apply at 600/day | Result |
| --- | ---: | ---: | ---: | --- |
| Sufficient | 53.4 | 80.1 | 80.1 | Current resources were sufficient. Equipment and worker savings qualified. |
| Rebalance | 53.4 | 73.5 | 80.1 | Eligible task move restored service with the same installed machine count. |
| Workers only | 53.4 | 66.7 | 80.1 | Shared pool increased 1 → 2. Manual slots stayed fixed. |
| Machines only | 53.4 | 72.0 | 80.1 | Physical equipment increased 1 → 2. An unused operator was released. |
| Both | 53.4 | 72.0 | 80.1 | Shared workers and physical equipment both increased 1 → 2. |
| Machine addition off | 53.4 | 72.0 | — | No permitted change improved the screened output. The 8.0 shortfall is displayed. |
| Machine cap | 53.4 | 56.4 | 72.0 | Best effort adds one worker within the two-machine cap. The review shows an 8.0 shortfall and a utilization warning. |
| Operator cap | 53.4 | 72.0 | — | The one-worker cap prevented a verified improvement. The 8.0 shortfall is displayed. |
| Scrap and batches | 52.9 | 81.0 | 81.0 | Automatic raw feed exceeded the 80 good-unit target. An explicit 80 raw units/hour remained 80 with batch size two and was shown to fall short in a separate run. |
| Shared workstation | 53.4 | 72.0 | 80.1 | Equipment and workforce increased while each line satisfied its independent 35 or 45 good-unit target. |

Additional tests verify that multiple automatic sources share one facility allocation, automatic feed fills the residual after a positive override, and factory output above 80 cannot conceal a shortfall on another line. Instead of hard-coding resource allocations, the small deterministic cases independently enumerate allocations and simulate their weighted costs across all three seeds. The rebalancing case verifies that all existing stations remain equipped, the machine count does not increase, and an eligible task moves with precedence intact. The browser workflow checks applied staffing and slots against the exact simulation replay and confirms the original inputs after Discard. The post-Apply line-ceiling diagnostic now uses the active parallel slots on a mandatory serial path.

## Reproduce

With pinned backend and frontend dependencies installed, run from the repository root.

```sh
(cd backend && python -m pytest -q)
(cd frontend && npm test && npm run build)
(cd backend && python -m tests.optimization.test_demand_expansion > /tmp/forgeyi-demand.json)
(cd backend && python -m tests.optimization.test_full_scope_workflow > /tmp/forgeyi-full-scope.json)
python -m uvicorn --app-dir backend app.main:app --host 127.0.0.1 --port 8000
```

With FastAPI running, run the second block in a separate terminal.

```sh
cd frontend
FORGEYI_E2E_API=http://127.0.0.1:8000 \
FORGEYI_E2E_FIXTURES=/tmp/forgeyi-full-scope.json \
FORGEYI_E2E_DEMAND=/tmp/forgeyi-demand.json \
FORGEYI_E2E_TRACE_DIR=/tmp/forgeyi-demand-traces npm test -- FullScopeWorkflow.test.jsx
```

The archive includes the prebuilt private preview, actual test output, synthetic data, recorded API/UI replay traces and a separate academic benchmark rerun. A–D source code, input data and the original academic results remain separate from product planning. The recovery revision applies locally on the review branch only.

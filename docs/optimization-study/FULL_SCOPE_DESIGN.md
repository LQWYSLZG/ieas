# Auto Optimization engineering design

Baselines: public 0694769e2ec76d23e6a92dff2eaa3d1adf513737, private site v68 fbe14d24ed7a30c9ea05e620f6bf04d0847e7687. Baseline simulator frontend 153 tests, backend 106 tests. The review branch starts at the public release built from that private source. The later controls-only patch is excluded.

| Decision | Automated serial | Manual, hybrid, flat, branching, shared or multiple lines |
| --- | --- | --- |
| Integer parallel slots per station | CBC assignment proposal plus resource search | Resource search, tasks remain at their station |
| Integer global operator capacity | Resource search | Resource search using the simulator's existing shared pool |
| Operation movement | Explicitly released tasks when the available station type is compatible, with cumulative precedence and nonempty stations | Same-station ordering may change under an explicit DAG. Interstation moves fixed. |
| Route and performance | Existing simulator | Existing simulator with either/all routing, merge, transport, priority and line identity |
| Evidence | A–D remain separately executable. Model proof applies only to its deterministic subproblem. | Bounded candidates and paired simulations. No global gap. |

An optional layout workforce override persists in the same shared context and saved layout as machine counts. Application is one reducer action. Simulation precedence is explicit request config, applied layout workforce, existing pools, implied requirement. Pool edits clear the applied override. Multiple existing pools continue to represent fungible shared capacity. Labor requirements belong to operations and are conserved. Station slots are physical machines only where the station has equipment.

Facility caps are hard. Layouts with an active limit never silently receive a larger proposed limit. Resource choices use existing objective weights (1:1, 3:1, 1:3) with physical machines and workers as count units. Task movements and slot changes break ties. Throughput is checked against measured baseline and available facility/line targets on paired samples. Under-target layouts are ranked by gap reduction before resource cost. Where visit rates depend on candidate resources, the simulator supplies actual workloads and throughput. The utilization ceiling screens measured busy share in general layouts and provides a deterministic takt-based capacity constraint in the serial MILP. Routing, availability, setup and queue effects remain in the simulator.

## Demand-increase acceptance extension

The Factory Simulator settings compute productive seconds per day as shifts per day × (shift seconds − break seconds). Daily demand is good finished units. It defines both takt and target throughput. Run Simulation and Auto-Optimize send that same scenario configuration and preserve source inputs. The backend derives effective raw feed for both. A demand or layout change invalidates earlier proposals. Apply persists the new resource counts and leaves the scenario inputs and source overrides available for the next run.

The optimizer resimulates the current factory at the new target before ranking any proposal. Small coordinated capacity increases and larger bounded probes supplement existing savings candidates and eligible task rebalancing. Facility and per-line service take priority over weighted workforce and machine cost. Each scale of search obeys operator caps, machine caps, per-station limits and the machine-addition switch. Without an explicit tighter limit, the interactive search can consider 16 extra processing slots per station and 32 extra concurrent workers above its staffing baseline. Best-effort improvements retain a visible residual shortfall. See [the 400-to-600 acceptance matrix](DEMAND_EXPANSION_VERIFICATION.md).

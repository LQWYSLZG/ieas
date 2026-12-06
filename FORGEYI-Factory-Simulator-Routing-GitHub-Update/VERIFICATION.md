# Factory Simulator release verification

- GitHub base `aa4951bc863cc0dc7ace6231dd3559278792ab36`
- Local release `8a9e8a80aff016d967185f53a654c77eb797c292`
- Expected Git tree `d3251398b9c95fe71eba4d6cb8ce4dc8e813ad3f`

## Changes

The workbook importer keeps separate recipes and routes for each product line at shared workstations. It separates observed operator IDs from shift staffing and requires available labor before running imported layouts with staffed tasks. Multi-line demand is allocated across lines and planned raw input accounts for scrap. Finished throughput is credited at compatible sinks.

Auto Optimization screens resource-saving recommendations for changes to WIP and lead time at the factory and on each line. Demand shortfall and explicit constraints still take priority, and the review surfaces verified trade-offs. The interface uses the manufacturing colors and the simplified review from private Site version 70. The academic A–D solver and experiment files are outside this update.

## Three Line Overlap at 1,000 units per day

The comparison used the Machines and Time Study workbooks, one eight-hour shift with 30 minutes of break, and seed 1555337761. The factory target was 133.33 finished units per hour. The corrected tests use controlled staffing inputs because the files contain worker observations and do not provide a verified total shift headcount.

| Corrected initial staffing | Baseline finished units/hour | Result |
| --- | ---: | --- |
| Six workers | 138.7 | All lines met their targets. The review withheld Apply when the resource cuts worsened WIP or lead time. |
| Five workers | 118.4 | Adding one worker and reducing Cutting from three machines to two raised rerun output to 139.6 and met every line target. Average WIP fell from 88.1 to 6.5. |

On the earlier deployed code, automatic feed injected the entire factory input target on each of three lines. The old optimizer cut inferred staffing from 26 to 11. Reported throughput fell from 182.0 to 139.3 units/hour, and 703 of the proposal's 1,033 measured completions were credited at the wrong sink.

The corrected test was exercised through the UI for the six-worker case and with paired seeded backend replays. The optimizer screens bounded candidate configurations. These results do not establish global optimality or real-floor performance without staffing and process validation. Advanced cross-station task moves on shared or branching lines remain outside its scope.

## Release checks

- 175 backend tests.
- 311 frontend tests and a production build.
- 28 real-API frontend workflows, including Apply and rerun at 600 per day and the no-change decision at 1,000 per day.
- The release installer was replayed against a clean checkout of the exact GitHub base, verified file checksums, and reproduced the tested Git tree.

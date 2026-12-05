# Auto Optimization experiment results

**Study code at execution** `8b30ce72491ea7fc664c76fca26723f02e1601d6`. `environment.json` fingerprints the actual model, runner and inputs. Measured on Linux-6.18.64-x86_64-with-glibc2.41, Python 3.12.16, PuLP 2.8.0, CBC 2.10.3, SimPy 4.1.1. CBC used one thread, fixed solver seeds and a 20-second limit per solve. The product's interactive limit is 30 seconds.

All 44 integer solves and 44 corresponding LP relaxations completed. CBC certified each integer result optimal with zero final gap. An independent checker accepted every incumbent. All four formulations agreed on the machine count and number of moved tasks for every case. Four cases also matched exhaustive enumeration. Rows below are measured results. LP objectives and certified objectives use (task count + 1) × machines + moves. Results for different task counts have different score scales.

| Instance | Machines / moves | A LP | B LP | C/D LP | Certified score | C/D covers |
|---|---:|---:|---:|---:|---:|---:|
| otto-20-1-adapted | 4 / 1 | 71.210 | 71.213 | 71.213 | 85 | 0 |
| syn-08-3-17 | 4 / 1 | 28.015 | 28.015 | 28.247 | 37 | 11 |
| syn-08-3-31 | 4 / 0 | 27.851 | 27.863 | 27.863 | 36 | 0 |
| syn-08-3-47 | 4 / 1 | 29.818 | 30.045 | 30.882 | 37 | 10 |
| syn-16-4-17 | 6 / 8 | 101.000 | 101.000 | 101.000 | 110 | 0 |
| syn-16-4-31 | 7 / 1 | 102.333 | 102.333 | 102.333 | 120 | 0 |
| syn-16-4-47 | 7 / 1 | 112.667 | 112.667 | 112.667 | 120 | 0 |
| syn-24-6-17 | 9 / 4 | 218.137 | 218.137 | 218.137 | 229 | 0 |
| syn-24-6-31 | 10 / 2 | 226.961 | 226.961 | 226.961 | 252 | 0 |
| syn-24-6-47 | 9 / 6 | 220.588 | 220.588 | 220.588 | 231 | 0 |
| tiny-5-3 | 3 / 1 | 18.500 | 18.500 | 18.500 | 19 | 4 |

## Formulation and search behavior

Cumulative precedence improved the explicit LP lower bound on 3 of 11 cases (threshold 0.0001 score units). The largest rise was 0.226 on the eight-task seed-47 case. Model rows for that instance rose from 22 to 29. On the largest seed-31 case the row count rose from 60 to 152 while its LP bound stayed at 226.961.

Capacity covers improved the LP bound on 2 cases. They were generated on 3 cases. The largest rise was 0.838 (seed 47, 8 tasks). The tiny example had four valid covers and an unchanged root bound. The bounded pair/triple search generated no covers for the other eight cases. All B and C node counts matched on this sample. CBC can conclude optimality during root processing even where the explicitly solved raw LP has a positive gap.

| Variant | Median runtime (seconds) | Total enumerated CBC nodes |
|---|---:|---:|
| A | 0.245 | 15,302 |
| B | 0.206 | 15,692 |
| C | 0.210 | 15,692 |
| D | 0.219 | 21,789 |

CBC explicitly accepted all eleven verified D starts. 3 starts already attained the final optimum. D finished faster than C on 5 of 11 instances in this run. On 24-task seed 31 its initial score was 300, its final score was 252, and its runtime was 11.676 seconds versus 8.239 for C. There was one timing trial per configuration. Solver co-tenancy and filesystem overhead can dominate the smallest timings. The LP and incumbent comparisons have stronger evidence than a ranking of solve speeds.

## Tiny sanity check

With task times 6, 4, 2, 3 and 3 seconds, the initial station loads are 10, 2 and 6. Effective capacity is 8 seconds per server. Keeping all three stations open requires at least three servers. Moving the four-second task from S1 to S2 yields loads 6, 6, 6, feasible with three servers. Zero moves would leave ten seconds on S1 and require a fourth server, so one move is the exact secondary optimum. Direct enumeration tested all 27 domain assignments, found 10 feasible assignments, and found a unique three-server/one-move optimum. Across four enumerated cases, 1,566 assignments were checked against compact/cumulative equivalence and every feasible one against the pair/triple covers.

## Paired simulation

Compared the verified B assignment with the initial assignment and installed machines on each case. Pool size is one in both layouts and every task is automated. There are 20 distinct paired seeds per row, 160 real simulation runs in total. Means below use the simulator's reported units/hour. The variance is the sample variance of after-minus-before throughput across seed pairs, in squared units/hour. The final column counts seeds retaining at least 99.5% of their paired baseline throughput.

| Case and offered arrivals | Machines before → after | Mean throughput before → after | Mean paired change | Paired variance | Before / after at target | Relative screen |
|---|---:|---:|---:|---:|---:|---:|
| tiny-5-3, 105% of target | 4 → 3 | 377.945 → 377.945 | 0.000 | 0.000 | 20/20 / 20/20 | 20/20 |
| syn-08-3-17, 105% of target | 6 → 4 | 63.120 → 63.120 | 0.000 | 0.000 | 20/20 / 20/20 | 20/20 |
| tiny-5-3, 150% of target | 4 → 3 | 540.050 → 540.050 | 0.000 | 0.000 | 20/20 / 20/20 | 20/20 |
| syn-08-3-17, 150% of target | 6 → 4 | 89.900 → 71.900 | -18.000 | 0.158 | 20/20 / 20/20 | 0/20 |

The eight-task candidate met the 60-unit/hour target in all 20 high-load replications yet lost 20.02% of baseline mean throughput at 150% offered load. In that condition every paired observation would fail the interactive 99.5% retention threshold. At 105% offered load the before/after throughputs matched at the precision exported by the simulator. The two synthetic systems and the added load sensitivity do not establish factory-wide throughput reliability.

## Reproduction and scope

The README under `experiments/optimization_study/` lists the exact commands. `outputs/benchmark.csv` contains all 44 comparisons and separates LP bounds from certified MILP bounds. The complete 88 solver records and tiny checks are in `outputs/solutions.json`. All observations are in `outputs/paired_simulation.csv` and `outputs/stress_paired_simulation.csv`. A standalone chart is available at `plots/bounds-and-runtime.png`.

The public ALB case supplies task times and a precedence DAG only. FORGEYI adds the fixed stations, parallel servers and utilization ceiling. This reconfiguration benchmark has different decision variables from the published SALBP-1 problem. Experimental machine reductions are relative to initially installed capacity, which deliberately includes spares in the generated families. The study excludes manual-only stations, shared or branching routes, re-entrant flow and staffing savings. It measures a deterministic objective and selected simulator scenarios. Production layout deployments and real plant performance were outside this experiment.

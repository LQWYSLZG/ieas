# Auto Optimization for one serial line

This engineering reference describes the CBC model actually built by `backend/app/optimization/study_solver.py` and its simulator adapter in `backend/app/optimization/serial_line.py`. It describes builder-assisted software for independent verification. Course submission and attribution remain subject to the instructor’s rules.

## Decision and domain

For one fixed product path from source to sink, choose the existing station for each real task and the number of parallel machine servers at each station. Every unit visits every station. An individual server processes one unit’s assigned tasks sequentially. The line’s geometry, material-flow edges, buffers and facility labor pool are fixed. The application checks for explicit, machine-paced operations. Manual or mixed-resource operations are outside the validated scope.

| Symbol | Meaning |
|---|---|
| $I$, $n=\lvert I\rvert$ | Tasks identified by original station ID and operation index for this run |
| $S=\{0,\ldots,K-1\}$ | Existing stations in physical source-to-sink order |
| $E_i\subseteq S$, $a_i$ | Eligible station indices and original station index for task $i$ |
| $P\subseteq I\times I$ | Acyclic directed predecessor-successor arcs |
| $t_i$, $T$ | Task work content and target takt, both measured in seconds per unit |
| $u$, $\rho_s$ | Utilization ceiling and station availability proxy, each in $(0,1]$ |
| $b_s=u\rho_sT$ | Work capacity allowed per server in seconds per unit at the target rate |
| $L_s,U_s$, $K_M$ | Integral server floor, upper bound and optional facility-wide machine cap |
| $c_m>0$ | User’s common machine-resource weight |
| $x_{is}$, $m_s$ | Binary task assignment on eligible pairs and integral server count |

The supported interface’s eligible set initially covers stations on the single physical line. A verified lock restricts it to one station. Offline instances can supply smaller task-specific eligibility sets. Equipment compatibility beyond these sets requires user knowledge. The form initially assumes the displayed task order and locks the tasks. Benchmark arcs come explicitly from each instance. The MILP allows two dependent tasks in the same station. Translation then enforces their execution order using a stable topological sort of the actual operations.

## Objective and constraints

The primary metric is $C=c_m\sum_s m_s$. For two allocations with equal primary cost, minimize the number of tasks moved. Define $d_i=\sum_{s\in E_i:s\ne a_i}x_{is}$, so $d_i=1$ automatically if a lock excludes the original station. All four formulations minimize the integer-scaled score

$$
F=(n+1)\sum_{s\in S}m_s+\sum_{i\in I}d_i.
$$

A single server changes the first term by $n+1$, while the total move count ranges from zero to $n$. Thus every improvement of one or more servers dominates any change in moved tasks. A common positive $c_m$ scales the reported primary cost and preserves its ordering. This encoding implements exact lexicographic priorities in one CBC call. The objective score in research files has dimensionless score units. Server totals, moves and primary cost are available separately. Facility-wide labor is exogenous, so its weight adds no decision-dependent cost.

All variants impose

$$
\begin{aligned}
\sum_{s\in E_i}x_{is}&=1 && (i\in I),\\
\sum_{i:s\in E_i}x_{is}&\ge1 &&(s\in S),\\
\sum_{i:s\in E_i}t_i x_{is}&\le b_s m_s &&(s\in S),\\
L_s\le m_s&\le U_s &&(s\in S),\\
\sum_s m_s&\le K_M &&\text{when a facility machine cap is supplied},\\
x_{is}&\in\{0,1\} &&(s\in E_i),\\
m_s&\in\mathbb Z &&(s\in S).
\end{aligned}
$$

Nonempty stations prevent the simulator from generating a fallback task at a station emptied by the optimizer. For the UI, $L_s=1$. The unconstrained upper bound $\max(1,\lceil\sum_i t_i/b_s\rceil)$ is sufficient even if every task were assigned to one station. The adapter intersects this with each active physical/user maximum, the facility cap, and the original server count when adding machines is disabled. Sum and local caps both bind. A fixed operator pool above a user-entered labor cap makes the input infeasible.

## Four comparable formulations

**A. Compact precedence.** Each arc $(i,j)\in P$ contributes one inequality:

$$
\sum_{s\in E_i}s x_{is}\le\sum_{s\in E_j}s x_{js}.
$$

**B. Cumulative precedence.** Replace each A inequality with the following for $k=0,\ldots,K-2$:

$$
\sum_{s\in E_j:s\le k}x_{js}\le\sum_{s\in E_i:s\le k}x_{is}.
$$

For an integer assignment, these prefix indicators switch from zero to one at the assigned station. If the successor appears first, the prefix at its station violates the inequality. If the predecessor appears first or they share a station, all prefixes hold. For fractional assignments define $G_i(k)=\sum_{s\le k} x_{is}$, taking ineligible terms as zero. Assignment implies $\sum_s s x_{is}=\sum_{k=0}^{K-2}(1-G_i(k))$. Summing the prefix inequalities implies A. Therefore B’s LP bound for this minimization can equal or exceed A’s within solver tolerance. Prefix inequalities are an established assembly-line balancing technique. Ritt and Costa analyze strengthened precedence formulations in *International Transactions in Operational Research* 25(4), 1345–1359 (2018). [Publisher and DOI](https://doi.org/10.1111/itor.12206)

**C. Cumulative precedence and capacity covers.** For a subset $Q$ of tasks eligible at station $s$ whose combined time exceeds $b_sU_s$, add

$$
\sum_{i\in Q}x_{is}\le |Q|-1.
$$

If all of $Q$ occupied that station it would violate its workload constraint even at maximum servers. This proof applies for arbitrary positive task durations and the specified station bound. The implementation visits stations in route order, then eligible pairs and triples in input order. It stops globally at 500 added cuts or 20,000 inspected subsets. It uses a relative $10^{-8}$ margin before adding a cut to avoid nearly equal floating-point comparisons. The recorded cut count measures exactly the generated inequalities. Direct enumeration uses the same eligible sets to check integer feasibility independently.

**D. C with a verified MIP start.** Try the original assignment and a stable topological greedy assignment. At each step the greedy method considers eligible destinations at or downstream of the latest assigned predecessor. It reserves enough remaining tasks to fill empty stations, respects maximum local capacity, and ranks candidates by incremental servers, preserving the original location and then station index. Compute integer machine counts from the assigned work and floors. Of the fully verified candidates, supply the one with the fewest servers then moves. An explicitly supplied invalid research seed is discarded. A failed heuristic triggers a cold solve of C. Submitted and CBC-accepted seeds are recorded independently. C and D have identical feasible sets and LP formulations.

## Evidence, status and interpretation

The LP experiment makes the assignment and machine variables continuous, maintaining bounds, objective, all rows and any covers. The LP result is the continuous objective before CBC integer search. CBC presolve and solver-native cuts can change the eventual branch-and-bound root. A dual lower bound and incumbent always use the same $F$ units. For incumbent $F_I>0$ and lower bound $F_B$, the reported relative gap is $100(F_I-F_B)/F_I$. A solve reaching the time limit reports an unknown gap when CBC supplies no usable bound. For a time-limited printed bound the parser backs off half of the last printed decimal unit to keep a conservative value. Runtime includes model building, solver invocation and log I/O. Each CBC call uses one worker, fixed random seeds and the configured elapsed-time limit, which defaults to 30 seconds.

Before exposing a candidate, the solver checks every submitted integer variable for finiteness and integrality, reconstructs each unique assignment, and directly verifies all eligible sets, machine bounds, total cap, nonempty stations, precedence and workloads. Checking raw solver termination separately from PuLP’s status prevents a stopped CBC run from being labeled optimal. A missing incumbent yields no proposed layout. Proven infeasibility carries no solution. Independent tiny-instance enumeration and raw measurements are in `experiments/optimization_study/`.

The availability factor is a planning proxy. Transfer, setup time, blocking, failures, scrap, arrivals and resource contention can change actual throughput. The normal interface compares original and proposed layouts under one matched simulation seed and rejects a throughput reduction greater than 0.5%. The offline paired replications measure simulation variability under their recorded configuration. Model optimality certifies the stated deterministic decision only. No facility staffing savings, running-factory guarantee or optimization of station opening is inferred. The legacy general-purpose and Gurobi solvers are reference implementations outside this comparison.

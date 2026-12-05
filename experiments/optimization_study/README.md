# Reproduce the serial-line optimization study

Run these commands from the source root containing `backend/` and `experiments/`. Use a fresh output directory to preserve the supplied measurements.

```sh
python -m venv .study-env
. .study-env/bin/activate
python -m pip install -r backend/requirements.txt
python experiments/optimization_study/generate_instances.py --directory study-inputs --download-otto
python experiments/optimization_study/run_experiments.py --directory study-inputs --output study-results --limit 20
python experiments/optimization_study/stress_arrivals.py --directory study-inputs --output study-results
python -m pip install matplotlib==3.10.8
python experiments/optimization_study/plot_results.py --csv study-results/benchmark.csv --output study-results/bounds-and-runtime.png
```

For offline use, pass `--otto-archive /path/to/SALBP_benchmark.zip` in place of `--download-otto`. With no Otto option, the generator writes ten synthetic cases. Those ten cases are also provided in `data/`. The importer verifies the SHA-256 of the selected ALB member before use. The archive and the adapted input from the external data are regenerated locally. Published comparison data and provenance are accessible in `outputs/`.

## Inputs and assumptions

Synthetic families use 8 tasks at 3 stations, 16 at 4, and 24 at 6. Each family uses seeds 17, 31, and 47. The generator assigns consecutive initial tasks to stations using the integer part of task index times station count divided by task count. Task times are uniform integers between 10 and 29 seconds. Each task may use its original station. The generator samples alternate stations within two positions with probability 0.78. End tasks remain fixed. Forward precedence arcs are sampled with probability min(0.40, 2.6/task count), so the graph is acyclic and the original assignment respects it. Initial work at each station determines the number of servers that can support it at an effective 51 seconds per server. All stations have 100% availability, 60-second takt and 85% utilization. Seed 31 adds a spare server at every station. Seeds 17 and 47 add spares at alternating stations and cap the whole facility at its original required count. Initial installed servers equal each station's resulting upper bound. These assumptions deliberately include removable spare servers. The five-task sanity case is hand-constructed.

The public case uses task times and precedence from Otto, A., Otto, C. and Scholl, A. (2013), *Systematic data generation and test design for solution algorithms on the example of SALBPGen for assembly line balancing*. European Journal of Operational Research 228(1), 33–45. The benchmark website identifies the original problem as SALBP-1. The selected ALB member is `small data set_n=20/instance_n=20_1.alb`. FORGEYI adds a fixed sequence of three stations, assigns initial positions by task number, allows every station for every task, installs two servers per station, sets an 85% utilization ceiling and uses the file's cycle time as takt. The comparative results apply to this adaptation. See the [authors' distribution and format documentation](https://assembly-line-balancing.de/salbp/benchmark-data-sets-2013/).

## Measurements

All four variants invoke the product's common solver. Each runs its own continuous relaxation and integer solve. Integer runtimes include Python model assembly and CBC execution. The best bound and incumbent are in scalar lexicographic score units, (task count + 1) × machine count + moved tasks. For these instances the machine weight is one. `gap_pct` is the certified MIP gap where known. `lp_gap_to_incumbent_pct` compares each model's LP objective with its own known incumbent. The chart uses one common best observed incumbent per case. CBC presolve and native cuts remain active for every integer solve. The benchmark runs each configuration once sequentially. CPU load and solver version affect node counts, runtimes and solutions terminated by time limit.

`solutions.json` includes each incumbent, LP solution score, raw termination text, D's feasible initial score and whether CBC explicitly acknowledged receiving that incumbent. C and D share the same integer formulation. The independent checker evaluates task domains, nonempty stations, capacities, precedence and the global cap directly. All four variants' claimed optima on cases of up to eight tasks are checked against exhaustive enumeration of all eligible assignments. Every feasible small-case assignment is also checked against all eligible pair and triple cover inequalities.

The throughput experiment selects the production formulation B on the hand-check case and the eight-task, seed-17 case. Both use an explicit serial simulation, fully automated tasks, 100% reliability, zero scrap and setup, instantaneous transport, station variability 0.15 and source variability 0.12. Arrival rate is 105% of the takt-derived target. Baseline and candidate share settings, pool of one available operator and seed within each pair. Each run lasts 7,200 seconds with 600 seconds of warmup. Seeds 12001–12020 are used. Recorded throughput is the real simulation's rounded units/hour output. Common seeds pair the runs but can generate different event sequences after a layout change. Summary fields report the sample variance of the 20 paired differences and target-attainment counts. Other cases have blank simulation fields. In a second sensitivity experiment the same two verified candidates receive arrivals at 150% of the takt-derived target, with everything else held constant. Its full seed-level observations are in `stress_paired_simulation.csv`; `stress_summary.json` reports both meeting the target and retaining 99.5% of baseline throughput. This is an exploratory higher-load stress test, and its results are reported separately from the original 105% condition.

`outputs/environment.json` records exact Python, solver/library versions, CBC binary checksum, source commit at execution, and per-file input/code SHA-256 hashes. A source ZIP without Git records a null checkout commit on rerun. Local system test dependencies and results are described in `docs/optimization-study/`. Installing Matplotlib is only needed to regenerate the chart.

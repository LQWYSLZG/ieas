"""Map a supported physical route into the serial MILP and back into a review copy."""
from __future__ import annotations

import math
from . import study_solver
from ..simulation.engine import _resolve_operator_capacity
from ..simulation.lines import resolve_lines
from ..simulation.models import Layout


class HardLimitError(ValueError):
    def __init__(self, category, message):
        super().__init__(message)
        self.category = category


def ordered_stations(layout):
    if len(layout.sources) != 1 or len(layout.sinks) != 1 or not layout.stations:
        raise ValueError("Auto-Optimize requires one source, one sink and at least one workstation.")
    elements = [*layout.sources, *layout.stations, *layout.buffers, *layout.sinks]
    ids = {el.id for el in elements}
    if len(ids) != len(elements):
        raise ValueError("Each material-flow element needs a unique ID.")
    incoming, outgoing = {}, {}
    for edge in layout.connections:
        src, dst = edge.source_id, edge.target_id
        if src not in ids or dst not in ids or src in outgoing or dst in incoming:
            raise ValueError("Auto-Optimize requires one serial path. Branches, merges and shared routes are unsupported.")
        outgoing[src], incoming[dst] = dst, src
    order = []
    seen = set()
    cur = layout.sources[0].id
    while cur is not None and cur not in seen:
        order.append(cur)
        seen.add(cur)
        cur = outgoing.get(cur)
    if cur is not None or seen != ids or order[-1] != layout.sinks[0].id or order[0] in incoming:
        raise ValueError("Connect every material-flow element on a single source-to-sink path without cycles.")
    by_id = {s.id: s for s in layout.stations}
    return [by_id[key] for key in order if key in by_id]


def make_instance(layout, constraints, config, *, planning_takt=None):
    stations = ordered_stations(layout)
    membership = resolve_lines(layout)
    if len(membership.lines) != 1 or any(membership.shared.values()):
        raise ValueError("Auto-Optimize supports one product line without shared workstations.")
    line = membership.lines[0]
    if any(not s.operations for s in stations):
        raise ValueError("Add explicit operations to every workstation before optimizing. Flat cycle times remain available in simulation.")
    if any(not s.has_machine or any(op.operators_required for op in s.operations) for s in stations):
        raise ValueError("This optimization supports automated, machine-paced tasks. Use Simulate for manual or hybrid lines.")
    # Preserve an explicit zero so invalid takt cannot become a hidden default.
    if planning_takt is not None:
        takt = planning_takt
    elif line.takt_time is not None:
        takt = line.takt_time
    elif line.target_throughput:
        takt = 3600 / line.target_throughput
    elif config.takt_time is not None:
        takt = config.takt_time
    else:
        takt = 3600 / config.target_throughput if config.target_throughput else 0
    if not math.isfinite(takt) or takt <= 0:
        raise ValueError("Enter a positive takt time or throughput target before optimizing.")
    pool = _resolve_operator_capacity(layout, config)
    op_cap = constraints.operator_cap or 0
    if op_cap and pool > op_cap:
        raise HardLimitError("operator_cap", f"The fixed pool has {pool} operators, above the entered cap of {op_cap}.")
    cap = constraints.machine_cap or None
    if cap is not None and cap < len(stations):
        raise HardLimitError("machine_cap", f"The {len(stations)} existing stations each require a server. The machine cap is {cap}.")
    per_station = constraints.per_station_machine_limit
    if per_station is not None and per_station < 1:
        raise HardLimitError("machine_cap", "Each existing workstation requires at least one machine.")
    if constraints.machine_weight <= 0:
        raise ValueError("A positive machine weight is required because facility staffing is fixed.")
    util = getattr(constraints, "utilization_ceiling", 0.85)
    work = sum(op.cycle_time for s in stations for op in s.operations)
    data = []
    tasks = []
    rank = {s.id: k for k, s in enumerate(stations)}
    for k, station in enumerate(stations):
        availability = station.reliability / 100
        # Sufficient finite solver bound: even assigning all work here cannot
        # require another server. Existing user-specified limits still bind.
        maximum = max(1, math.ceil(work / (util * availability * takt)))
        if not constraints.allow_add_machines:
            maximum = min(maximum, station.num_machines)
        if per_station is not None:
            maximum = min(maximum, per_station)
        if cap is not None:
            maximum = min(maximum, cap)
        data.append(dict(id=station.id, availability=availability, min=1, max=maximum, current=station.num_machines))
        for index, op in enumerate(station.operations):
            tasks.append(dict(id=f"{station.id} {index}", seconds=op.cycle_time, origin=k, eligible=list(range(len(stations)))))
    lookup = {t["id"]: t for t in tasks}
    locked = {}
    for lock in constraints.locks:
        if lock.operation not in lookup or lock.station_id not in rank:
            raise ValueError("A station lock references an unknown task or workstation. Review the locks.")
        k = rank[lock.station_id]
        if lock.operation in locked and locked[lock.operation] != k:
            raise ValueError(f"Conflicting station locks for {lock.operation}.")
        locked[lock.operation] = k
        lookup[lock.operation]["eligible"] = [k]
    arcs = [(arc.before, arc.after) for arc in constraints.precedence]
    # Legacy callers omitting precedence receive assumed route order. An
    # explicit empty list is meaningful and permits independent operations.
    if not arcs and "precedence" not in getattr(constraints, "model_fields_set", set()):
        arcs = list(zip(lookup, list(lookup)[1:]))
    instance = dict(tasks=tasks, stations=data, precedences=arcs, takt=takt, util=util,
                    cap=cap, machine_weight=constraints.machine_weight)
    order = study_solver.topological_order(instance)
    # Propagate earliest feasible rank to diagnose impossible locks before CBC.
    predecessors = {task: [] for task in lookup}
    for i,j in arcs:
        predecessors[j].append(i)
    earliest = {}
    for task in order:
        floor = max((earliest[p] for p in predecessors[task]), default=0)
        eligible = [k for k in lookup[task]["eligible"] if k >= floor]
        if not eligible:
            raise HardLimitError("locks", f"Station locks conflict with precedence at {task}. Review the assigned stations.")
        earliest[task] = min(eligible)
    return instance


def translate(layout: Layout, instance, assignment, machines):
    if not study_solver.verify_solution(instance, assignment, machines):
        raise ValueError("The solver proposal failed independent assignment or machine-capacity verification.")
    proposal = layout.model_copy(deep=True)
    ordered = ordered_stations(proposal)
    operations = {f"{s.id} {i}": op for s in ordered for i, op in enumerate(s.operations)}
    for station, count in zip(ordered, machines):
        station.operations = []
        station.num_machines = count
    for task in study_solver.topological_order(instance):
        ordered[assignment[task]].operations.append(operations[task])
    return proposal

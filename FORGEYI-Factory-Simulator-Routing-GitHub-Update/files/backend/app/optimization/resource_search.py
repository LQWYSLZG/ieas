"""Simulation-verified resource recommendations for the existing factory network."""
from collections import defaultdict
from dataclasses import replace
from itertools import combinations_with_replacement
from statistics import fmean
from time import monotonic

from pulp import PulpSolverError

from ..simulation.demand import plan_demand
from ..simulation.models import DemandCheck
from ..simulation.engine import (
    SimulationBudgetExceeded,
    _resolve_operator_capacity,
    run_simulation,
)
from ..simulation.lines import resolve_lines
from . import serial_line, study_solver
from .model_builder import ChangeListItem

SEEDS = (12345, 17291, 24107)
CANDIDATE_LIMIT = 64
MAX_SLOT_INCREASE = 16
MAX_WORKER_INCREASE = 32
INTERACTIVE_SECONDS = 45
KEEP = 0.995


def station_order(layout, constraints, serial):
    """Validate task rules and return per-station operation lists for fixed routing."""
    owner = {f"{s.id} {i}": (s.id, i)
             for s in layout.stations for i in range(max(1, len(s.operations)))}
    locks = {}
    for lock in constraints.locks:
        if lock.operation not in owner or lock.station_id not in {s.id for s in layout.stations}:
            raise ValueError("A station lock references an unknown operation or workstation.")
        if locks.setdefault(lock.operation, lock.station_id) != lock.station_id:
            raise ValueError(f"Conflicting station locks for {lock.operation}.")
    arcs = [(rule.before, rule.after) for rule in constraints.precedence]
    order = study_solver.topological_order({
        "tasks": [{"id": task} for task in owner], "precedences": arcs,
    })
    stations = {s.id: s for s in layout.stations}
    predecessors = defaultdict(set)
    for edge in layout.connections:
        predecessors[edge.target_id].add(edge.source_id)
    membership = resolve_lines(layout).element_lines

    def guaranteed_before(before, after):
        # Prove dominance only. Cross-branch ordering would need an explicit join
        # synchronization model for operation precedence, so does not pass here.
        if not set(membership.get(after, ())) <= set(membership.get(before, ())):
            return False
        pending = [after]
        visited = {before}
        while pending:
            node = pending.pop()
            if node in visited:
                continue
            visited.add(node)
            if not predecessors[node]:
                return False
            pending.extend(predecessors[node])
        return True

    fixed_feasible = all(owner[task][0] == dest for task, dest in locks.items())
    for before, after in arcs:
        a, b = owner[before][0], owner[after][0]
        if a != b and not guaranteed_before(a, b):
            if not serial:
                raise ValueError(f"Cannot guarantee {stations[a].name} before {stations[b].name} on this route.")
            fixed_feasible = False
    reordered = defaultdict(list)
    for task in order:
        sid, index = owner[task]
        if stations[sid].operations:
            reordered[sid].append(stations[sid].operations[index])
    return fixed_feasible, layout.model_copy(update={
        "stations": [s.model_copy(update={"operations": reordered[s.id]}) for s in layout.stations]
    })


def rates(result):
    return {None: result.throughput, **{line.line_id: line.throughput for line in result.lines}}


def gap(result, targets, resolution):
    output = rates(result)
    return sum(max(0, target - min(resolution, target * 0.01) - output.get(key, 0)) / target
               for key, target in targets.items() if target > 0)


def keeps_service(before, after, targets, resolution):
    old, new = rates(before), rates(after)
    for key, rate in old.items():
        target = targets.get(key, 0)
        needed = target - min(resolution, target * 0.01)
        # Protect existing service exactly when this scope is already short.
        # A scope with a target may trade excess output for resource savings.
        # With no target, protect measured baseline output.
        floor = min(rate, needed) if target > 0 else rate * KEEP
        if new.get(key, 0) + 1e-8 < floor:
            return False
    return True


def preserves_flow(before, after):
    """Protect factory and line flow when a proposal offers resource savings alone."""
    def by_scope(result):
        return {None: result, **{line.line_id: line for line in result.lines}}

    prior = [by_scope(run) for run in before]
    proposed = [by_scope(run) for run in after]
    for scope in prior[0]:
        # Allow one WIP display increment and one second of lead time across
        # paired runs. This keeps reporting noise from blocking safe savings.
        for metric, tolerance in (("wip_total", 0.1), ("avg_lead_time", 1.0)):
            increase = fmean(getattr(new[scope], metric) - getattr(old[scope], metric)
                             for old, new in zip(prior, proposed))
            if increase > tolerance + 1e-8:
                return False
    return True


def expansion_trials(start, pool, slot_limits, worker_limit, station_priority, needs_labor):
    """Offer small coordinated upgrades first, then wider bounded jumps."""
    axes = [i for i in station_priority if slot_limits[i] > start[i]]
    if needs_labor and worker_limit > pool:
        axes.insert(0, len(start))
    upper = (*slot_limits, worker_limit)
    original = (*start, pool)

    for size in (1, 2):
        # Probe the main bottlenecks first and leave a budget for larger jumps.
        for choices in combinations_with_replacement(axes[:12 if size == 1 else 5], size):
            vector = list(original)
            for axis in choices:
                vector[axis] += 1
            if all(n <= bound for n, bound in zip(vector, upper)):
                yield tuple(vector[:-1]), vector[-1]

    for step in (2, 4, 8, 16, 32):
        grown = tuple(min(n + step, bound) for n, bound in zip(start, slot_limits))
        workers = min(pool + step, worker_limit) if needs_labor else pool
        yield start, workers
        yield grown, pool
        yield grown, workers
        for i in station_priority:
            if grown[i] > start[i]:
                one = (*start[:i], grown[i], *start[i + 1:])
                yield one, workers
                yield one, pool


def resource_changes(layout, proposal, before_p, after_p):
    changes = []
    origins = {id(op): (s, f"{s.id} {i}") for s in layout.stations for i, op in enumerate(s.operations)}

    def sequence(station):
        return [f"{op.name} [{origins[id(op)][1]}]" for op in station.operations]

    for old, new in zip(layout.stations, proposal.stations):
        label = f"{old.name} [{old.id}]"
        for op in new.operations:
            source, key = origins[id(op)]
            if source.id != new.id:
                changes.append(ChangeListItem(
                    "operation_move", new.id, new.name,
                    f"{op.name} [{key}]: {source.name} [{source.id}] → {label}",
                    operation_name=op.name, from_station_id=source.id, from_station_name=source.name,
                ))
        prior, planned = sequence(old), sequence(new)
        if prior != planned:
            changes.append(ChangeListItem(
                "sequence_change", old.id, old.name,
                f"{label} operation order: {' → '.join(prior)} to {' → '.join(planned)}",
            ))
        if old.num_machines != new.num_machines:
            noun = "physical machines" if old.has_machine else "manual work slots"
            changes.append(ChangeListItem(
                "machine_delta" if old.has_machine else "slot_delta", old.id, old.name,
                f"{label} {noun}: {old.num_machines} → {new.num_machines}",
                delta=new.num_machines - old.num_machines,
            ))
    if before_p != after_p:
        changes.append(ChangeListItem("operator_delta", "facility-workforce", "Shared workforce",
                                      f"Shared workforce: {before_p} → {after_p} operators", delta=after_p - before_p))
    return changes


def optimize_resources(layout, constraints, config, result_type):
    deadline = monotonic() + INTERACTIVE_SECONDS
    try:
        serial_line.ordered_stations(layout)
        assignment = resolve_lines(layout)
        serial = len(assignment.lines) == 1 and not any(assignment.shared.values())
        strong = (serial and
                  all(s.has_machine and s.operations and not any(o.operators_required for o in s.operations)
                      for s in layout.stations))
    except ValueError:
        serial = strong = False
    try:
        fixed_feasible, fixed = station_order(layout, constraints, serial)
        eligibility = serial_line.task_destinations(layout, constraints.operation_eligibility, constraints.locks)
        if any(not allowed for allowed in eligibility.values()):
            raise ValueError("Conflicting operation destinations.")
        if set(constraints.machine_relocation_groups) - {s.id for s in layout.stations if s.has_machine}:
            raise ValueError("Machine relocation groups must identify equipped stations.")
    except ValueError as error:
        return result_type(status="validation_failed", message=str(error))
    if not fixed_feasible and not serial:
        return result_type(status="infeasible", binding_category="locks",
                           message="An interstation lock requires a task move. This network supports resource changes and same-station ordering only.")

    assignment = resolve_lines(layout)
    demand = plan_demand(layout, config, assignment)
    observed = {None: demand.facility, **demand.lines}
    scope_names = {None: "Factory", **{line.line_id: line.name for line in assignment.lines}}
    if not any(observed.values()) and not any(s.arrival_rate > 0 for s in layout.sources):
        return result_type(status="validation_failed", message="Enter a throughput target, takt time, or source arrival rate to evaluate this layout.")
    physical = tuple(s.has_machine for s in layout.stations)
    current = tuple(s.num_machines for s in layout.stations)
    start_workers = _resolve_operator_capacity(layout, config)
    requirements = [o.operators_required for s in layout.stations
                    for o in (s.all_operations() or [s])]
    worker_min = max(requirements, default=0)
    operator_cap = constraints.operator_cap or None
    machine_cap = constraints.machine_cap or None
    physical_groups = defaultdict(list)
    for i, s in enumerate(layout.stations):
        group = constraints.machine_relocation_groups.get(s.id)
        if s.has_machine and group:
            physical_groups[group].append(i)
    group_capacity = {i: sum(current[j] for j in group) - len(group) + 1
                      for group in physical_groups.values() for i in group}
    if not constraints.allow_add_machines:
        physical_total = sum(n for n, equipped in zip(current, physical) if equipped)
        machine_cap = min(machine_cap, physical_total) if machine_cap is not None else physical_total
    station_cap = constraints.per_station_machine_limit
    manual_limit = constraints.manual_slot_limit
    def simulate(candidate, seed):
        return run_simulation(candidate, config.model_copy(update={"seed": seed, "operator_count": None}),
                              deadline=deadline, demand=demand)

    seeds = tuple(dict.fromkeys((config.seed if config.seed is not None else SEEDS[0], *SEEDS)))[:len(SEEDS)]
    original = layout.model_copy(update={"applied_operator_count": start_workers})
    try:
        before = tuple(simulate(original, seed) for seed in seeds)
    except SimulationBudgetExceeded as error:
        return result_type(status="no_feasible_timeout", message=str(error))

    # A fixed run can only count whole completions. Allow at most one unit of
    # sampling resolution plus the reporting roundoff, capped at 1% of target.
    resolution = 3600 / (config.duration_seconds - config.warmup_seconds) + 0.05

    def shortfall(results):
        return sum(gap(result, observed, resolution) for result in results) / len(results)

    def checks(after=None):
        samples = after or before
        current = rates(before[0])
        proposed = rates(after[0]) if after else {}
        assessments = []
        for key, target in observed.items():
            if target <= 0:
                continue
            shortfall = max(0.0, target - min(rates(sample).get(key, 0) for sample in samples))
            status = ("met" if shortfall <= 1e-8 else
                      "within_sample_resolution" if shortfall <= min(resolution, target * 0.01) else "shortfall")
            assessments.append(DemandCheck(
                scope=scope_names[key], target_units_per_hour=target,
                current_units_per_hour=current.get(key, 0),
                proposed_units_per_hour=proposed.get(key, 0) if after else None,
                max_shortfall_units_per_hour=shortfall, attainment=status,
            ))
        return assessments

    if operator_cap is not None and operator_cap < worker_min:
        return result_type(status="infeasible", binding_category="operator_cap",
                           before_metrics=before[0], demand_checks=checks(), paired_runs=len(before),
                           message=f"An operation needs {worker_min} concurrent operators. The facility cap is {operator_cap}.")
    if (machine_cap is not None and machine_cap < sum(physical)) or (station_cap == 0 and any(physical)):
        return result_type(status="infeasible", binding_category="machine_cap",
                           before_metrics=before[0], demand_checks=checks(), paired_runs=len(before),
                           message=f"The {sum(physical)} equipped workstations each require at least one machine.")

    baseline_gap = shortfall(before)
    # Observed busy shares use actual dynamic visits and include uptime in the
    # denominator. Avoid tightening an unchanged over-ceiling bottleneck.
    def healthy(previous, candidate):
        by_id = {s.station_id: s for s in previous.stations}
        for s in candidate.stations:
            old = by_id[s.station_id]
            ceiling = constraints.utilization_ceiling * max(0, 100 - s.down_pct)
            original_ceiling = constraints.utilization_ceiling * max(0, 100 - old.down_pct)
            if s.utilization - ceiling > max(0, old.utilization - original_ceiling) + 0.15:
                return False
        return True

    def allowed(counts, workers):
        if not constraints.allow_add_machines:
            if any(sum(counts[i] - current[i] for i in group) > 0 for group in physical_groups.values()):
                return False
            if any(n > old for i, (n, old) in enumerate(zip(counts, current))
                   if physical[i] and i not in group_capacity):
                return False
        if any((n != old if manual_limit is None else n > manual_limit)
               for n, old, equipped in zip(counts, current, physical) if not equipped):
            return False
        return ((operator_cap is None or workers <= operator_cap) and workers >= worker_min and
                (machine_cap is None or sum(n for n, equipped in zip(counts, physical) if equipped) <= machine_cap) and
                all(n >= 1 and (not equipped or (
                    (station_cap is None or n <= station_cap)
                )) for n, old, equipped in zip(counts, current, physical)))

    def cost(counts, workers):
        machines = sum(n for n, equipped in zip(counts, physical) if equipped)
        manual = sum(n for n, equipped in zip(counts, physical) if not equipped)
        return round(constraints.operator_weight * workers + constraints.machine_weight * machines
                     + (constraints.manual_slot_weight * manual if manual_limit is not None else 0), 10)

    baseline_cost = cost(current, start_workers)
    def within_flow_limits(result):
        return ((constraints.max_average_wip is None or result.wip_total <= constraints.max_average_wip)
                and (constraints.max_average_lead_time is None
                     or result.avg_lead_time <= constraints.max_average_lead_time))

    baseline_valid = allowed(current, start_workers) and all(within_flow_limits(result) for result in before)
    slot_limits = tuple(
        min(n + MAX_SLOT_INCREASE if constraints.allow_add_machines else min(n + MAX_SLOT_INCREASE, group_capacity.get(i, n)),
            station_cap if station_cap is not None else n + MAX_SLOT_INCREASE,
            machine_cap if machine_cap is not None else n + MAX_SLOT_INCREASE)
        if equipped else (n if manual_limit is None else min(n + MAX_SLOT_INCREASE, manual_limit))
        for i, (n, equipped) in enumerate(zip(current, physical))
    )
    worker_limit = min(operator_cap, max(worker_min, start_workers) + MAX_WORKER_INCREASE) if operator_cap is not None else max(worker_min, start_workers) + MAX_WORKER_INCREASE
    winner = None
    evaluated = set()
    search_limit = None
    serial_status = None
    serial_unavailable = False
    candidates = 0
    blocked_flow_savings = False

    def consider(template, counts, workers, proof=None):
        nonlocal winner, candidates, blocked_flow_savings
        if (workers > worker_limit or any(n > limit for n, limit in zip(counts, slot_limits)) or
                not allowed(counts, workers)):
            return False
        orders = tuple(tuple(id(o) for o in s.operations) for s in template.stations)
        key = counts, workers, orders
        if key in evaluated:
            return False
        if candidates >= CANDIDATE_LIMIT:
            raise SimulationBudgetExceeded(f"Reached the limit of {CANDIDATE_LIMIT} candidate allocations.")
        if monotonic() >= deadline:
            raise SimulationBudgetExceeded("Reached the interactive search time limit.")
        evaluated.add(key)
        candidates += 1
        proposal = template.model_copy(update={"applied_operator_count": workers, "stations": [
            station.model_copy(update={"num_machines": n}) for station, n in zip(template.stations, counts)]})
        samples = []
        within_headroom = True
        for prior, seed in zip(before, seeds):
            candidate = simulate(proposal, seed)
            if not within_flow_limits(candidate) or not keeps_service(prior, candidate, observed, resolution):
                return False
            within_headroom &= healthy(prior, candidate)
            samples.append(candidate)
        if not any(s.throughput > 0 for s in samples):
            return False
        gap_score = shortfall(samples)
        # A capped, short-of-demand run can still demonstrate a useful
        # improvement, even if a bottleneck remains saturated. Surface that
        # residual headroom explicitly. Savings and target plans keep the
        # utilization protection.
        if not within_headroom and not (baseline_gap > 0 and 0 < gap_score < baseline_gap - 1e-8):
            return False
        score = cost(counts, workers)
        savings_only = score < baseline_cost and gap_score >= baseline_gap - 1e-8
        if baseline_valid and savings_only and not preserves_flow(before, samples):
            blocked_flow_savings = True
            return False
        changes = resource_changes(layout, proposal, start_workers, workers)
        if not constraints.allow_add_machines:
            previous = {station.id: station for station in layout.stations}
            next_stations = {station.id: station for station in proposal.stations}
            for group in physical_groups.values():
                stations = [layout.stations[i] for i in group]
                donors = [station for station in stations for _ in range(max(
                    0, station.num_machines - next_stations[station.id].num_machines))]
                for index, change in enumerate(changes):
                    if change.kind != "machine_delta" or not change.delta or change.delta <= 0:
                        continue
                    if change.station_id not in {station.id for station in stations}:
                        continue
                    assigned, donors = donors[:change.delta], donors[change.delta:]
                    source_names = ", ".join(f"{station.name} [{station.id}]" for station in assigned)
                    receiver = previous[change.station_id]
                    changes[index] = replace(change, description=(
                        f"{change.description}. Transfer from {source_names} to {receiver.name} "
                        f"[{receiver.id}], under the declared interchangeability assumption."))
        if not changes:
            return False
        if baseline_valid:
            if gap_score > baseline_gap + 1e-8:
                return False
            if gap_score >= baseline_gap - 1e-8 and score >= baseline_cost:
                reorders = any(item.kind == "sequence_change" for item in changes)
                if baseline_gap > 0 or not reorders:
                    return False
        movement = sum(item.kind == "operation_move" for item in changes)
        candidate_checks = checks(samples)
        # If the current factory is undersized, prefer a fully proven target
        # hit to a sampling-resolution result before comparing resource costs.
        inexact = sum(row.attainment != "met" for row in candidate_checks) if baseline_gap > 0 else 0
        rank = (gap_score, inexact, score, movement, sum(abs(a-b) for a,b in zip(counts, current)))
        if winner is None or rank < winner[0]:
            winner = (rank, proposal, tuple(samples), changes, proof, within_headroom)
        return True

    try:
        if strong:
            model_constraints = constraints.model_copy(update={"machine_weight": constraints.machine_weight or 1})
            try:
                target = max(observed.values())
                model = serial_line.make_instance(layout, model_constraints,
                    config.model_copy(update={"operator_count": 0}), planning_takt=3600 / target if target else None)
            except serial_line.HardLimitError as error:
                return result_type(status="infeasible", before_metrics=before[0], binding_category=error.category,
                                   message=str(error), demand_checks=checks(), paired_runs=len(before))
            except ValueError:
                # Resource sizing still has a real route and can use measured
                # baseline throughput when no serial takt is identifiable.
                model = None
            if model is not None:
                try:
                    solution = study_solver.solve(model, variant="B", time_limit_s=min(15, max(0.1, deadline - monotonic())))
                except PulpSolverError:
                    solution = {"status": "no_feasible_timeout"}
                    serial_unavailable = True
                serial_status = solution["status"]
                if serial_status in ("optimal", "feasible_timeout"):
                    try:
                        if not study_solver.verify_solution(model, solution["assignment"], solution["machines"]):
                            raise ValueError("Resource bounds or operation assignment failed verification.")
                        proposal = serial_line.translate(layout, model, solution["assignment"], solution["machines"])
                    except serial_line.EmptyRecipeError:
                        proposal = None
                    except (ValueError, KeyError, IndexError) as error:
                        return result_type(status="validation_failed", message=f"Invalid serial solver incumbent: {error}")
                    workers = 0 if constraints.operator_weight > 0 else min(start_workers, operator_cap if operator_cap is not None else start_workers)
                    if proposal is not None:
                        consider(proposal, tuple(s.num_machines for s in proposal.stations), workers,
                                 (serial_status, solution.get("gap_pct")) if constraints.machine_weight > 0
                                 and not physical_groups else None)

        if serial:
            # These candidates retain the serial task order. Check explicit
            # rules/locks as well before any simulation.
            order = [s.id for s in serial_line.ordered_stations(layout)]
            for recipes in serial_line.boundary_assignments(layout, eligibility):
                ranks = {task: (k, j) for k, sid in enumerate(order) for j, task in enumerate(recipes[sid])}
                ranks.update({f"{sid} 0": (k, 0) for k, sid in enumerate(order) if not recipes[sid]})
                if any(ranks[rule.before] >= ranks[rule.after] for rule in constraints.precedence):
                    continue
                if any(ranks[lock.operation][0] != order.index(lock.station_id) for lock in constraints.locks):
                    continue
                template = serial_line.layout_with_assignment(layout, recipes)
                for p in dict.fromkeys((max(worker_min, start_workers), worker_min,
                                        max(worker_min, start_workers) + 1)):
                    consider(template, current, p)

        if fixed_feasible:
            start = tuple(
                min(n, limit) if limit is not None else n
                for n, limit in zip(current, (station_cap if equipped else manual_limit for equipped in physical))
            )
            if machine_cap is not None:
                surplus = sum(n for n, equipped in zip(start, physical) if equipped) - machine_cap
                reduced = list(start)
                busy = {s.station_id: s.utilization for s in before[0].stations}
                for i in sorted(range(len(start)), key=lambda i: busy.get(layout.stations[i].id, 0)):
                    if surplus <= 0:
                        break
                    if physical[i]:
                        cut = min(surplus, reduced[i] - 1)
                        reduced[i] -= cut
                        surplus -= cut
                start = tuple(reduced)
            p_start = max(worker_min, start_workers)
            if operator_cap is not None:
                p_start = min(p_start, operator_cap)
            # Always probe the smallest pool and largest safe step independently.
            # Then refine from verified incumbents using neighborhoods.
            workers = list(dict.fromkeys([worker_min, p_start, (worker_min+p_start)//2, max(worker_min, p_start-1)]))
            if baseline_gap > 0 and worker_min > 0:
                workers.extend(p_start + step for step in (1, 2))
            consider(fixed, start, p_start)
            for p in workers:
                consider(fixed, start, p)
            minimum = tuple(1 if equipped or manual_limit is not None else n for n, equipped in zip(start, physical))
            for p in workers[:3]:
                consider(fixed, minimum, p)
            if baseline_gap > 0:
                busy = {s.station_id: s.utilization for s in before[0].stations}
                priority = sorted(range(len(start)), key=lambda i: -busy.get(layout.stations[i].id, 0))
                for group in physical_groups.values():
                    for recv in priority:
                        if recv not in group:
                            continue
                        for donor in group:
                            if donor != recv and start[donor] > 1:
                                relocated = list(start)
                                relocated[donor] -= 1
                                relocated[recv] += 1
                                consider(fixed, tuple(relocated), p_start)
                for counts, p in expansion_trials(start, p_start, slot_limits, worker_limit, priority, worker_min > 0):
                    consider(fixed, counts, p)
                    if candidates >= CANDIDATE_LIMIT * 2 // 3:
                        # Reserve part of the budget to trim and compare the
                        # verified capacity configurations found so far.
                        break
            for i, count in enumerate(start):
                if count > 1:
                    candidate = (*start[:i], count - 1, *start[i+1:])
                    for p in (worker_min, p_start):
                        consider(fixed, candidate, p)
            for _ in range(3):
                active = winner[1] if winner is not None else None
                anchor = tuple(s.num_machines for s in active.stations) if active and not any(
                    c.kind == "operation_move" for c in winner[3]) else start
                pool = active.applied_operator_count if active else p_start
                for i in range(len(anchor)):
                    n = anchor[i]
                    increments = {1, n - 1}
                    if baseline_gap > 0:
                        increments.update((n + 1, n + 2))
                    for count in sorted(increments):
                        if count < 1 or count == n:
                            continue
                        candidate = (*anchor[:i], count, *anchor[i+1:])
                        consider(fixed, candidate, pool)
                        if pool > worker_min and physical[i]:
                            consider(fixed, candidate, worker_min)
                if pool > worker_min:
                    consider(fixed, anchor, (worker_min + pool) // 2)
                    consider(fixed, anchor, pool - 1)
                if winner is None or winner[1] is active:
                    break
    except SimulationBudgetExceeded as error:
        search_limit = str(error)

    bounds = (f"Started {candidates} of up to {CANDIDATE_LIMIT} allocations within a {INTERACTIVE_SECONDS}s budget, "
              f"with up to {MAX_SLOT_INCREASE} extra machines per equipped station and "
              f"{MAX_WORKER_INCREASE} extra operators above the starting pool or minimum crew, subject to your limits. "
              + ("Manual work slots stay fixed. " if manual_limit is None
                 else f"Authorized manual slot cap per station: {manual_limit}. ")
              + ("Moves are limited to confirmed compatible destinations on a single serial route. "
                 if serial else "This topology supports resource and same-station order changes; cross-station moves are held fixed. ")
              + ("Shared equipment and labor serve each line’s own recipe where provided. " if any(assignment.shared.values()) else ""))
    if winner is None:
        if serial_status == "no_feasible_timeout" or search_limit:
            reason = search_limit or ("The serial solver was unavailable." if serial_unavailable
                                      else "The serial solver reached its time limit.")
            return result_type(status="no_feasible_timeout", before_metrics=before[0],
                               message=f"{reason} Search found no verified improvement. {bounds}",
                               demand_checks=checks(), paired_runs=len(before))
        if not fixed_feasible:
            return result_type(status="infeasible", before_metrics=before[0], binding_category="locks",
                               message="No verified reassignment satisfies the station locks and precedence.",
                               demand_checks=checks(), paired_runs=len(before))
        message = ("No tested allocation improved service or saved resources while preserving throughput, flow and the entered limits."
                   if baseline_valid else
                   "The baseline exceeds an entered limit. No allocation tested met both that limit and the service checks.")
        if baseline_gap > 0:
            message = "The current factory falls short of demand. " + message
        if blocked_flow_savings:
            message += " Lower-resource options increased WIP or lead time at the factory or on a line."
        return result_type(status="no_improvement", before_metrics=before[0], message=message + " " + bounds,
                           demand_checks=checks(), paired_runs=len(before))

    rank, proposal, samples, changes, proof, within_headroom = winner
    status, bound = proof if proof else ("feasible_timeout", None)
    assessment = checks(samples)
    residual_shortfall = any(row.attainment == "shortfall" for row in assessment)
    proposal_gap, _, proposal_cost, _, _ = rank
    savings_with_shortfall = (baseline_gap > 0 and proposal_gap >= baseline_gap - 1e-8
                             and proposal_cost < baseline_cost)
    message = (f"Screened with {len(samples)} paired simulation seeds. "
               + ("The current factory falls short at the requested demand. This proposal adds capacity. "
                  if baseline_gap > 0 and any((c.delta or 0) > 0 for c in changes) else "")
               + ("Some demand remains unmet. " if residual_shortfall else "")
               + ("The proposal reduces resource cost without increasing the measured shortfall. "
                  if residual_shortfall and savings_with_shortfall else "")
               + ("The best-effort plan increases utilization above the preferred ceiling at one or more stations. "
                  if not within_headroom else "")
               + ("The paired runs showed higher WIP or longer lead time at the factory or on a line. "
                  if not preserves_flow(before, samples) else "")
               + ("Resource search returned the best candidate tested. "
                  if not proof else "The solver gap applies only to the deterministic serial task and machine model."))
    return result_type(status=status, proposed_layout=proposal, before_metrics=before[0], after_metrics=samples[0],
                       change_list=changes, optimality_gap_pct=bound, message=message + bounds + (search_limit or ""),
                       verification="serial_milp" if proof else "resource_search", paired_runs=len(samples),
                       demand_checks=assessment)

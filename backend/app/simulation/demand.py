"""Shared good-output targets and raw feed rates for simulation and optimization."""
from collections import defaultdict
from dataclasses import dataclass
import math

from .lines import LineAssignment
from .models import Layout, SimulationConfig
from .routing import product_routes

MAX_AUTO_RAW_PER_HOUR = 20_000
MIN_PLANNING_YIELD = 0.02


@dataclass(frozen=True)
class DemandPlan:
    facility: float
    lines: dict[str, float]
    raw_rates: dict[str, float]
    batch_rates: dict[str, float]


def plan_demand(layout: Layout, config: SimulationConfig, assignment: LineAssignment) -> DemandPlan:
    facility = config.target_throughput or (3600 / config.takt_time if config.takt_time else 0)
    lines = {line.line_id: line.target_throughput if line.target_throughput is not None else
             (3600 / line.takt_time if line.takt_time else 0) for line in assignment.lines}
    original_mode = layout.source_feed_mode == "original"
    original_batches = {s.id: s.arrival_rate or config.target_throughput or 1e6 for s in layout.sources}
    # Explicit line demand is independent of the facility goal. Any unassigned
    # portion of the facility goal is apportioned once, across unspecified lines.
    by_line = defaultdict(list)
    for source in layout.sources:
        by_line[assignment.element_lines[source.id][0]].append(source)
    station_yield = {s.id: 1 - s.scrap_rate / 100 for s in layout.stations}
    routes = product_routes(layout, assignment)

    def route_yield(source_id):
        outgoing = routes[assignment.element_lines[source_id][0]]
        # Serial paths get their exact expected quality yield. For branching,
        # count each reachable workstation once, including every possible route.
        # This conservative planning estimate leaves routing and yield validation
        # to the simulator. The visited set avoids counting a shared merge twice.
        visited = set()
        pending = [source_id]
        quality = 1.0
        while pending:
            item = pending.pop()
            if item not in visited:
                visited.add(item)
                quality *= station_yield.get(item, 1)
                pending.extend(edge.target_id for edge in outgoing.get(item, []))
        return quality

    yields = {source.id: route_yield(source.id) for source in layout.sources}
    def fixed_raw_rate(source):
        if original_mode:
            return original_batches[source.id] * source.batch_size
        return source.arrival_rate

    supplied = {line_id: sum(fixed_raw_rate(s) * yields[s.id] for s in sources)
                for line_id, sources in by_line.items()}
    flexible = [line_id for line_id, sources in by_line.items() if any(s.arrival_rate == 0 for s in sources)]
    unspecified = [line.line_id for line in assignment.lines if line.line_id in by_line
                   and line.target_throughput is None and line.takt_time is None]
    extra = max(0, facility - sum(lines.values()))
    fixed_supply = sum(supplied[line_id] for line_id in unspecified)
    credit = min(1, extra / fixed_supply) if fixed_supply else 0
    for line_id in unspecified:
        lines[line_id] = supplied[line_id] * credit
    residual = max(0, extra - fixed_supply)
    flexible_unspecified = [line_id for line_id in unspecified if line_id in flexible]
    for line_id in flexible_unspecified:
        lines[line_id] += residual / len(flexible_unspecified)

    if original_mode:
        # Legacy arrivals stay batch-based. Demand accounting still allocates
        # the factory target once and preserves any explicit line targets.
        return DemandPlan(facility, lines, {s.id: fixed_raw_rate(s) for s in layout.sources}, original_batches)

    feed_goals = dict(lines)
    if not flexible_unspecified:
        # Explicit line targets remain service minima. Where needed, allocate
        # remaining factory feed only to lines that have an automatic source.
        for line_id in flexible:
            feed_goals[line_id] += residual / len(flexible)

    raw_rates = {s.id: s.arrival_rate for s in layout.sources if s.arrival_rate > 0}
    horizon = (config.duration_seconds - config.warmup_seconds) / 3600
    for line_id, sources in by_line.items():
        goal = feed_goals[line_id]
        auto = [s for s in sources if s.arrival_rate == 0]
        if not auto:
            continue
        assigned = max(0, goal - supplied[line_id]) / len(auto)
        for source in auto:
            estimated_yield = yields[source.id]
            if facility == 0 and not any(lines.values()):
                # Preserve the established saturated-feed experiment when no
                # demand or takt is configured at either scope.
                raw_rates[source.id] = 1e6
                continue
            # Reserve two estimated sampling deviations for scrap exposure.
            # An explicit override is never inflated or replaced. Actual
            # throughput must still qualify on each simulated sample.
            reserve = 2 * math.sqrt(assigned * (1 - estimated_yield) / horizon)
            raw_required = (assigned + reserve) / max(estimated_yield, MIN_PLANNING_YIELD)
            # The engine dispatches whole batches in a finite observation
            # window. Round the auto allocation up by less than one batch.
            batch_count = math.ceil(min(raw_required, MAX_AUTO_RAW_PER_HOUR) * horizon / source.batch_size - 1e-10)
            raw_rates[source.id] = min(MAX_AUTO_RAW_PER_HOUR, max(0, batch_count) * source.batch_size / horizon)
    batch_rates = {s.id: raw_rates[s.id] / s.batch_size for s in layout.sources}
    return DemandPlan(facility, lines, raw_rates, batch_rates)

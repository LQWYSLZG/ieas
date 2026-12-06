"""Recommendation engine for the Factory Floor Simulator.

Analyzes simulation results to produce ranked, actionable improvement suggestions.

This module is deliberately aligned with the frontend ResultsPanel diagnosis so
that whenever the results view flags a problem (over-takt, blocked, starved,
machine-down, unavailable crews, at-capacity, or a line ceiling below
demand), the Optimize step produces at least one plain-language, shop-owner
friendly recommendation for it. It also keeps the existing WIP/buffer,
transport-waste, and line-imbalance recommendations so they co-exist.

The core diagnosis is factored into a scope-agnostic helper so it can run
against the whole factory or against a single line's stations, buffers, and
target/takt. The public API exposes both ``generate_recommendations`` (the
whole-factory rollup, backward compatible) and ``generate_line_recommendations``
(one line's scoped recommendations).
"""

from .lines import nominal_serial_rate
from .models import (
    Buffer,
    BufferMetrics,
    Layout,
    LineBalanceMetrics,
    OperatorMetrics,
    PerLineResult,
    Recommendation,
    SimulationResult,
    StationMetrics,
)
from typing import Optional


# Sensitive thresholds, kept in step with the frontend ResultsPanel diagnosis.
OVER_TAKT_MARGIN = 0.5
BLOCKED_THRESHOLD = 15.0
STARVED_THRESHOLD = 15.0
DOWN_THRESHOLD = 10.0
DOWN_HIGH_THRESHOLD = 25.0
AT_CAPACITY_THRESHOLD = 85.0

# Retained thresholds for the existing WIP / transport / balance rules.
HIGH_WIP_THRESHOLD = 10.0
TRANSPORT_WASTE_THRESHOLD = 10.0
BALANCE_THRESHOLD = 70.0

# New waste-diagnosis thresholds (diagnosis-depth-extension).
SCRAP_THRESHOLD = 10.0          # Scrap_Pct >= this emits defect_waste (Req 4.4)
SCRAP_HIGH_THRESHOLD = 25.0     # severity high at/above this, else medium
SETUP_RATIO_THRESHOLD = 0.5     # setup_impact >= this emits setup_waste (Req 5.4)


def _diagnose(
    stations: list[StationMetrics],
    buffers: list[BufferMetrics],
    operators: list[OperatorMetrics],
    line_balance: LineBalanceMetrics,
    target_throughput: Optional[float],
    layout: Layout,
    takt: Optional[float],
    input_misses_demand: bool = False,
) -> list[Recommendation]:
    """Run the diagnosis against one scope (whole factory or a single line).

    Produces at least one actionable recommendation for each problem the results
    view would flag within this scope, then adds the WIP/buffer and line-balance
    recommendations for the scope's own stations/buffers/balance. Deduplicates by
    (element_id, problem) and sorts by severity.

    ``layout`` supplies static element definitions (station and buffer records);
    ``stations``, ``buffers``, ``operators``, ``line_balance``, ``target_throughput``,
    and ``takt`` define the scope. Transport waste is a whole-factory concern and
    is handled only by the whole-factory caller, so it is intentionally omitted here.
    """
    recommendations: list[Recommendation] = []
    station_map = {s.id: s for s in layout.stations}
    buffer_map = {b.id: b for b in layout.buffers}

    # Per-station diagnosis (mirrors the ResultsPanel).
    for sm in stations:
        station = station_map.get(sm.station_id)
        name = sm.station_name
        ect = sm.effective_cycle_time / (station.num_machines if station else sm.parallel_slots)
        util = sm.utilization

        over_takt_flagged = False

        # OVER TAKT: the station can't keep pace with demand, the real bottleneck.
        if takt and ect > takt + OVER_TAKT_MARGIN:
            over_takt_flagged = True


            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="bottleneck",
                severity="high",
                action=f"Reduce work at '{name}' or test added capacity. Its nominal time per "
                       f"unit across the current slots is {ect:.0f}s, versus a {takt:.0f}s takt.",
                description=f"At the full line rate, '{name}' would take {ect:.0f}s per unit "
                            f"across its current slots against a {takt:.0f}s takt.",
            ))

        # BLOCKED: finishes work but can't hand it off.
        if sm.blocked_pct >= BLOCKED_THRESHOLD:
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="blocking",
                severity="high" if sm.blocked_pct >= 30 else "medium",
                action=f"Fix the step after '{name}': it finishes work but can't pass it on "
                       f"{sm.blocked_pct:.0f}% of the time. Add buffer space or speed up the "
                       f"downstream station.",
                description=f"'{name}' is blocked {sm.blocked_pct:.0f}% of the time. Completed units "
                            f"have nowhere to go because the next step is full or too slow.",
            ))

        # STARVED: waits for parts from upstream.
        if sm.starved_pct >= STARVED_THRESHOLD:
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="starvation",
                severity="high" if sm.starved_pct >= 30 else "medium",
                action=f"Feed '{name}' faster: it waits for parts {sm.starved_pct:.0f}% of the time. "
                       f"Speed up or unblock the upstream step.",
                description=f"'{name}' sits starved {sm.starved_pct:.0f}% of the time. An upstream "
                            f"step can't feed it fast enough.",
            ))

        # MACHINE DOWN: breakdown/repair time.
        if sm.down_pct >= DOWN_THRESHOLD:
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="machine_downtime",
                severity="high" if sm.down_pct >= DOWN_HIGH_THRESHOLD else "medium",
                action=f"Improve reliability of '{name}': the machine is down {sm.down_pct:.0f}% of "
                       f"the time for breakdowns/repair. Consider preventive maintenance or a backup "
                       f"machine.",
                description=f"'{name}' loses {sm.down_pct:.0f}% of its time to breakdowns and repair, "
                            f"cutting into everything it could otherwise produce.",
            ))

        # AT CAPACITY: high utilization, not already flagged over-takt.
        elif util >= AT_CAPACITY_THRESHOLD and not over_takt_flagged:
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="bottleneck",
                severity="medium",
                action=f"'{name}' runs at {util:.0f}% with little slack. Add capacity or offload "
                       f"work to keep the line stable.",
                description=f"'{name}' is at {util:.0f}% utilization. It has almost no headroom, so any "
                            f"hiccup upstream or downstream will stall the line.",
            ))

        # DEFECT WASTE: the station scraps a meaningful fraction of its output.
        if sm.scrap_pct >= SCRAP_THRESHOLD:
            sev = "high" if sm.scrap_pct >= SCRAP_HIGH_THRESHOLD else "medium"
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="defect_waste",
                severity=sev,
                action=f"Cut scrap at {name}: {sm.scrap_pct:.1f} percent of its units are scrapped. "
                       f"Check fixtures, materials, and inspection at this step.",
                description=f"{name} scraps {sm.scrap_pct:.1f} percent of what it makes, so real "
                            f"capacity and material are lost to defects.",
            ))

        # SETUP WASTE: a one-time setup that is large against the cycle time.
        if station and station.setup_time > 0 and sm.setup_impact >= SETUP_RATIO_THRESHOLD:
            recommendations.append(Recommendation(
                element_id=sm.station_id,
                element_name=name,
                problem="setup_waste",
                severity="medium",
                action=f"Reduce changeover at {name}: setup is {station.setup_time:.0f}s, about "
                       f"{sm.setup_impact:.1f} times its cycle time. Apply quick-changeover methods.",
                description=f"{name} carries {station.setup_time:.0f}s of setup, a ratio of "
                            f"{sm.setup_impact:.1f} against its cycle time. This reflects a one-time "
                            f"setup as modeled, not a recurring per-unit loss.",
            ))

    for op in operators:
        if op.required > op.supplied:
            recommendations.append(Recommendation(
                element_id=op.pool_id,
                element_name=op.pool_name,
                problem="labor_constraint",
                severity="high",
                action=f"Review crew size. One operation needs {op.required} workers together and the shared pool has {op.supplied}.",
                description="That operation cannot start at the configured staffing level.",
            ))
        elif input_misses_demand and op.avg_wait_time > 0:
            recommendations.append(Recommendation(
                element_id=op.pool_id,
                element_name=op.pool_name,
                problem="labor_constraint",
                severity="medium",
                action=f"Investigate crew availability. Requests waited {op.avg_wait_time:g}s on average and output missed demand.",
                description="Waiting was observed in the shared pool. Simulate a staffing change to measure its effect on good output.",
            ))

    # Only a mandatory serial route has a station-derived line-wide bound.
    ceiling = nominal_serial_rate(layout)
    if ceiling is not None and target_throughput and ceiling < target_throughput * 0.98:

        recommendations.append(Recommendation(
            element_id="line_ceiling",
            element_name="Line Ceiling",
            problem="low_throughput",
            severity="high",
            action=f"Current station work and slots cap nominal output at {ceiling:.0f}/hr, "
                   f"below the {target_throughput:.0f}/hr target. Test task rebalancing or additional slots.",
            description="This nominal bound assumes current task assignments and parallel slots. "
                        "The simulation also accounts for labor, losses and flow.",
        ))

    # Existing WIP / buffer recommendations.
    for bm in buffers:
        buf = buffer_map.get(bm.buffer_id)
        if not buf:
            continue
        if bm.avg_level > buf.capacity * 0.8 or bm.overflow_count > 0:
            recommendations.append(Recommendation(
                element_id=buf.id,
                element_name=buf.name,
                problem="wip_explosion",
                severity="high" if bm.overflow_count > 0 else "medium",
                action=f"Investigate why WIP is accumulating at '{buf.name}': downstream may be too "
                       f"slow or buffer too small.",
                description=f"Buffer '{buf.name}' averages {bm.avg_level:.0f}/{buf.capacity} units. "
                            f"Overflowed {bm.overflow_count} times (causing upstream blocking).",
            ))

    # Existing line imbalance recommendation.
    if line_balance.balance_efficiency < BALANCE_THRESHOLD:
        spread = line_balance.cycle_time_spread
        recommendations.append(Recommendation(
            element_id="line_balance",
            element_name="Line Balance",
            problem="line_imbalance",
            severity="medium",
            action=f"Redistribute work between stations: cycle time spread is {spread:.0f}s "
                   f"(fastest: {line_balance.fastest_station_cycle:.0f}s, "
                   f"slowest: {line_balance.slowest_station_cycle:.0f}s).",
            description=f"Line balance efficiency is {line_balance.balance_efficiency:.0f}%. "
                        f"Some stations are overloaded while others are idle.",
        ))

    return _dedupe_and_sort(recommendations)


def _dedupe_and_sort(recommendations: list[Recommendation]) -> list[Recommendation]:
    """Deduplicate by (element_id, problem), keeping the first (higher priority as
    emitted) entry, then sort by severity."""
    deduped: list[Recommendation] = []
    seen: set[tuple[str, str]] = set()
    for rec in recommendations:
        key = (rec.element_id, rec.problem)
        if key in seen:
            continue
        seen.add(key)
        deduped.append(rec)

    severity = {"high": 0, "medium": 1, "low": 2}
    deduped.sort(key=lambda r: severity[r.severity])
    return deduped


def generate_line_recommendations(layout: Layout, per_line_result: PerLineResult) -> list[Recommendation]:
    """Generate recommendations scoped to a single line.

    Runs the shared diagnosis against this line's stations, buffers, line balance,
    and effective target/takt. Operators are drawn from the whole layout for now
    (per-line operator attribution is a later increment). A shared station appears
    in each served line's ``.stations`` list, so its recommendation naturally
    surfaces under each line it serves (Req 5.4, 5.6).

    Transport waste is a whole-factory concern and is not attributed per line, so
    it is intentionally excluded here.
    """
    # Operators are not yet attributed per line; use the layout-wide requirement
    # picture. Build OperatorMetrics stand-ins from operator pools is out of scope,
    # so no operator pool metrics are available on a PerLineResult; pass an empty
    # list to keep the per-line labor rule quiet until per-line labor lands.
    operators: list[OperatorMetrics] = []
    return _diagnose(
        stations=per_line_result.stations,
        buffers=per_line_result.buffers,
        operators=operators,
        line_balance=per_line_result.line_balance,
        target_throughput=per_line_result.target_throughput,
        layout=layout,
        takt=per_line_result.takt_time,
    )


def generate_recommendations(layout: Layout, result: SimulationResult) -> list[Recommendation]:
    """Generate optimization recommendations from simulation results.

    Produces the whole-factory rollup: at least one actionable recommendation for
    each problem the results view would flag, plus the WIP/buffer, transport-waste,
    and line-balance recommendations. Deduplicates by (element_id, problem) and
    sorts by severity.

    When ``result.lines`` is present, this also populates each
    ``result.lines[i].recommendations`` by running ``generate_line_recommendations``
    for that line. The returned list remains the whole-factory aggregate (the union
    across the whole layout, deduped) so existing callers keep working. For a
    single-line layout the per-line list matches this aggregate.
    """
    # Whole-factory diagnosis over the full station/buffer/operator scope.
    aggregate = _diagnose(
        stations=result.stations,
        buffers=result.buffers,
        operators=result.operators,
        line_balance=result.line_balance,
        target_throughput=result.target_throughput,
        layout=layout,
        takt=result.line_balance.takt_time,
        input_misses_demand=bool(result.throughput_gap_pct) or any(line.throughput_gap_pct for line in result.lines),
    )

    # Transport / walking waste is a whole-factory concern, so it is appended to
    # the aggregate only (not attributed to any single line).
    if result.transport.transport_waste_pct > TRANSPORT_WASTE_THRESHOLD:
        aggregate.append(Recommendation(
            element_id="transport",
            element_name="Transport System",
            problem="walking_waste",
            severity="medium",
            action=f"Reduce transport distances: {result.transport.transport_waste_pct:.0f}% of lead "
                   f"time is non-value-added movement. Consider rearranging layout to bring stations "
                   f"closer.",
            description=f"Transport accounts for {result.transport.transport_waste_pct:.0f}% of total lead "
                        f"time. Total distance: {result.transport.total_distance:.0f}m, "
                        f"total transport time: {result.transport.total_transport_time:.0f}s.",
        ))
        aggregate = _dedupe_and_sort(aggregate)

    # Populate each line's own recommendations when a per-line breakdown exists.
    for per_line in result.lines:
        per_line.recommendations = generate_line_recommendations(layout, per_line)

    return aggregate

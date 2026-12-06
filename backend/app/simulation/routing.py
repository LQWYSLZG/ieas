"""Resolve eligible material-flow edges before starting a simulation."""
from collections import defaultdict

from .lines import LineAssignment
from .models import Connection, Layout


def product_routes(layout: Layout, assignment: LineAssignment) -> dict[str, dict[str, list[Connection]]]:
    """Compile edges that respect declared line ownership and can reach a valid sink."""
    declared = {s.id: set(s.line_ids) for s in layout.stations}
    declared.update({item.id: {item.line_id} if item.line_id else set()
                     for item in (*layout.sources, *layout.buffers, *layout.sinks)})
    known = {line.line_id for line in assignment.lines}
    for edge in layout.connections:
        if not set(edge.line_ids) <= known:
            raise ValueError(f"Connection '{edge.id}' references an unknown production line.")
        for node in (edge.source_id, edge.target_id):
            scope = declared.get(node, set())
            if scope and not set(edge.line_ids) <= scope:
                raise ValueError(f"Connection '{edge.id}' assigns a route to an incompatible element '{node}'.")

    sources_by_line = defaultdict(list)
    for source in layout.sources:
        sources_by_line[assignment.element_lines[source.id][0]].append(source.id)
    result = {}
    for line, sources in sources_by_line.items():
        def compatible(node):
            return not declared.get(node) or line in declared[node]

        sink_ids = {sink.id for sink in layout.sinks if compatible(sink.id)}
        outgoing = defaultdict(list)
        parents = defaultdict(list)
        for edge in layout.connections:
            if ((not edge.line_ids or line in edge.line_ids) and compatible(edge.source_id)
                    and compatible(edge.target_id) and edge.source_id not in sink_ids):
                outgoing[edge.source_id].append(edge)
                parents[edge.target_id].append(edge.source_id)

        reaches_sink = set(sink_ids)
        pending = list(sink_ids)
        while pending:
            for parent in parents[pending.pop()]:
                if parent not in reaches_sink:
                    reaches_sink.add(parent)
                    pending.append(parent)
        for source in sources:
            if source not in reaches_sink:
                raise ValueError(f"Source '{source}' has no compatible finished-good path for '{line}'.")

        active = set()
        pending = list(sources)
        while pending:
            node = pending.pop()
            if node in active:
                continue
            active.add(node)
            for edge in outgoing[node]:
                if edge.target_id not in reaches_sink:
                    raise ValueError(f"Connection '{edge.id}' leads away from all valid sinks for '{line}'.")
                pending.append(edge.target_id)
        result[line] = {node: outgoing[node] for node in active if outgoing[node]}

    return result

/** Build a narrow, atomic simulator layout update for an accepted proposal. */

import type { Layout, LayoutAction, Station } from "../types";

/**
 * The only station fields Apply writes. Deliberately a narrow shape so x and y
 * (and every other station field) can never leak into a dispatched update: the
 * type itself forbids it.
 */
export interface StationApplyUpdates {
  operations: Station["operations"];
  operators_required: Station["operators_required"];
  num_machines: Station["num_machines"];
}

/** An UPDATE_ELEMENT action carrying exactly the three apply fields. */
export type ApplyAction = {
  type: "UPDATE_ELEMENT";
  id: string;
  updates: StationApplyUpdates;
};

/**
 * Build the full, ordered list of UPDATE_ELEMENT dispatches that apply the
 * proposed layout to the current one (Req 9.2, 9.3). Pure: it reads the two
 * layouts and returns actions, dispatching nothing.
 *
 * For each station in the proposed layout that has a matching station id in the
 * current layout, it emits one UPDATE_ELEMENT whose updates object carries only
 * operations, operators_required, and num_machines from the proposed station.
 * x and y are never read and never written, so positions are preserved by the
 * reducer's merge (Req 9.4). A proposed station id absent from the current
 * layout is skipped so apply never adds or removes a box.
 *
 * The Operation objects are carried by reference from the proposed layout's
 * station, which the backend built as a deep copy of the current layout's
 * Operation objects, so cycle_time and operators_required on each operation are
 * conserved exactly (mirrors how APPLY_BALANCE conserves Operation objects).
 */
export function buildApplyActions(
  currentLayout: Layout,
  proposedLayout: Layout,
): ApplyAction[] {
  const currentIds = new Set(currentLayout.stations.map((s) => s.id));
  const actions: ApplyAction[] = [];

  for (const proposed of proposedLayout.stations) {
    // Only update stations that exist on the current canvas. Matching is by id.
    if (!currentIds.has(proposed.id)) continue;

    actions.push({
      type: "UPDATE_ELEMENT",
      id: proposed.id,
      updates: {
        // The station contents (operation-to-station assignment), Req 9.2.
        operations: proposed.operations,
        // The station operator count and machine count, Req 9.3.
        operators_required: proposed.operators_required,
        num_machines: proposed.num_machines,
      },
    });
  }

  return actions;
}

/** Validate the entire line balance before constructing a new layout. */
export function applyBalanceAssignment(layout: Layout, assignment: Record<string, string[]>): Layout | null {
  if (Object.keys(assignment).length !== layout.stations.length) return null;
  const available = new Map<string, Station["operations"][number]>(layout.stations.flatMap(s =>
    s.operations.map((op, i) => [`${s.id} ${i}`, op] as const)
  ));
  let changed = false;
  const stations = [];
  for (const station of layout.stations) {
    if (!Object.prototype.hasOwnProperty.call(assignment, station.id)) return null;
    const keys = assignment[station.id];
    if (!Array.isArray(keys) || (station.operations.length === 0) !== (keys.length === 0)) return null;
    const operations = [];
    for (const [index, key] of keys.entries()) {
      const operation = available.get(key);
      if (!operation) return null;
      available.delete(key);
      changed ||= key !== `${station.id} ${index}`;
      operations.push(operation);
    }
    changed ||= operations.length !== station.operations.length;
    stations.push({ ...station, operations });
  }
  return changed && available.size === 0 ? { ...layout, stations } : null;
}

function recipesMatch(current: Layout, proposed: Layout): boolean {
  const currentById = new Map(current.stations.map(s => [s.id, s]));
  if (currentById.size !== proposed.stations.length ||
      new Set(proposed.stations.map(s => s.id)).size !== currentById.size) return false;
  const lineRecipes = (station: Station) => JSON.stringify(Object.entries(station.line_operations ?? {})
    .sort(([a], [b]) => a.localeCompare(b)).map(([line, operations]) => [line, operations.map(op =>
      [op.name, op.cycle_time, op.min_ct ?? null, op.max_ct ?? null, op.operators_required, op.observed_operator_ids ?? []])]));
  for (const station of proposed.stations) {
    const old = currentById.get(station.id);
    if (!old || lineRecipes(old) !== lineRecipes(station) || (old.operations.length === 0) !== (station.operations.length === 0) ||
        !Number.isSafeInteger(station.num_machines) || station.num_machines < 1) return false;
  }
  const tasks = (layout: Layout) => layout.stations.flatMap(s => s.operations.map(op =>
    JSON.stringify([op.name, op.cycle_time, op.operators_required, op.min_ct ?? null, op.max_ct ?? null])
  )).sort();
  const prior = tasks(current);
  const candidate = tasks(proposed);
  return prior.length === candidate.length && prior.every((key, i) => key === candidate[i]);
}

/** Install station resource changes and the shared workforce in one reducer dispatch. */
export function applyOptimizeProposal(
  currentLayout: Layout,
  proposedLayout: Layout | null | undefined,
  dispatch: (action: LayoutAction) => void,
): boolean {
  if (!proposedLayout || !recipesMatch(currentLayout, proposedLayout)) return false;

  let actions: ApplyAction[];
  try {
    actions = buildApplyActions(currentLayout, proposedLayout);
  } catch {
    // Planning failed before any dispatch: leave the canvas unchanged (Req 9.7).
    return false;
  }

  const updates = new Map(actions.map(action => [action.id, action.updates]));
  const workforce = proposedLayout.applied_operator_count;
  if (workforce != null && (!Number.isSafeInteger(workforce) || workforce < 0)) return false;
  dispatch({
    type: "APPLY_OPTIMIZATION",
    layout: {
      ...currentLayout,
      ...(workforce != null ? { applied_operator_count: workforce } : {}),
      stations: currentLayout.stations.map(station => ({ ...station, ...updates.get(station.id) })),
    },
  });
  return true;
}

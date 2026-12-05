import { useSyncExternalStore } from "react";
import { workspace } from "../../platform/workspace/store";
import type { Data } from "./workbook";

export const emptyData: Data = { sales: [], stock: [], names: "", skipped: 0 };
const inventoryId = "inventory-import";
const allLocations = "All locations";
let snapshot = { data: emptyData, scope: allLocations };
const listeners = new Set<() => void>();

function update(data: Data, scope = allLocations) {
  snapshot = { data, scope };
  listeners.forEach(listener => listener());
}

let publishedData: Data | undefined;
workspace.subscribe(event => {
  const inventory = workspace.list().find(dataset => dataset.id === inventoryId);
  const data = inventory && workspace.select("inventory", inventory)?.data;
  if (data === publishedData && event !== "clear") return;
  publishedData = data;
  update(data ?? emptyData);
});

export function setSharedData(data: Data) {
  if (data.practice) {
    update(data);
  } else if (data.sales.length || data.stock.length || data.audit || data.sourceFiles?.length) {
    const { practice: _practice, ...input } = data;
    workspace.publish(inventoryId, "inventory", input.names || "Inventory Import", input);
  } else {
    const priorRevision = workspace.revision();
    workspace.remove(inventoryId);
    if (priorRevision === workspace.revision()) update(emptyData);
  }
}

export function exitSharedPractice() {
  if (!snapshot.data.practice) return;
  const { previous, scope } = snapshot.data.practice;
  update(previous, scope);
}

export function setSharedScope(scope: string) { update(snapshot.data, scope); }
export function getSharedData() { return snapshot; }
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useSharedData() { return useSyncExternalStore(subscribe, getSharedData, getSharedData); }

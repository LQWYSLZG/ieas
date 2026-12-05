import { useSyncExternalStore } from "react";
import type { LotImport } from "../../pages/inventory-assistant/lots";
import type { Data } from "../../pages/inventory-assistant/workbook";

import type { ProductionPlan } from "../../pages/production-assistant/planning";

export const manufacturingImportId = "manufacturing-time-study";

type DatasetPayloads = {
  "inventory-lots": LotImport & { sourceFiles: File[] };
  production: ProductionPlan & { sourceFiles: File[] };
  manufacturing: { sourceFiles: File[] };
  inventory: Omit<Data, "practice">;
};

type DatasetKind = keyof DatasetPayloads;
type DatasetRef = Readonly<{ id: string; version: number }>;
type Dataset<K extends DatasetKind = DatasetKind> = K extends DatasetKind ? DatasetRef & Readonly<{
  kind: K;
  name: string;
  importedAt: string;
  data: DatasetPayloads[K];
}> : never;
export type DatasetInput = { [K in DatasetKind]: { id: string; kind: K; name: string; data: DatasetPayloads[K] } }[DatasetKind];

function immutableCopy<T>(value: T): T {
  if (Array.isArray(value)) return Object.freeze(value.map(immutableCopy)) as T;
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, immutableCopy(item)])
    )) as T;
  }
  // File bytes are immutable and remain available for Inventory's per-file reparse.
  return value;
}

export function createWorkspaceStore() {
  let datasets: readonly Dataset[] = Object.freeze([]);
  let revision = 0;
  let clearVersion = 0;
  const listeners = new Set<(event: "change" | "clear") => void>();

  function notify(event: "change" | "clear" = "change") {
    revision++;
    listeners.forEach(listener => listener(event));
  }

  return {
    subscribe(listener: (event: "change" | "clear") => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    list: () => datasets,
    revision: () => revision,
    clearVersion: () => clearVersion,
    publishBatch(inputs: DatasetInput[]) {
      if (new Set(inputs.map(input => input.id)).size !== inputs.length) throw Error("Select one current source per dataset type.");
      const prepared = inputs.map(input => Object.freeze({ ...input, data: immutableCopy(input.data),
        version: revision + 1, importedAt: new Date().toISOString() }) as Dataset);
      datasets = Object.freeze([...datasets.filter(entry => !prepared.some(input => input.id === entry.id)), ...prepared]);
      notify();
    },
    publish<K extends DatasetKind>(id: string, kind: K, name: string, data: DatasetPayloads[K]) {
      const dataset = Object.freeze({
        id, kind, name, data: immutableCopy(data),
        version: revision + 1,
        importedAt: new Date().toISOString(),
      }) as Dataset<K>;
      datasets = Object.freeze([...datasets.filter(existing => existing.id !== id), dataset]);
      notify();
    },
    select<K extends DatasetKind>(kind: K, selection: DatasetRef): Dataset<K> | undefined {
      const match = datasets.find(dataset =>
        dataset.kind === kind && dataset.id === selection.id && dataset.version === selection.version
      );
      return match as Dataset<K> | undefined;
    },
    remove(id: string) {
      const remaining = datasets.filter(dataset => dataset.id !== id);
      if (remaining.length === datasets.length) return;
      datasets = Object.freeze(remaining);
      notify();
    },
    clear() {
      clearVersion++;
      datasets = Object.freeze([]);
      notify("clear");
    },
  };
}

export const workspace = createWorkspaceStore();
export const useWorkspaceDatasets = () => useSyncExternalStore(workspace.subscribe, workspace.list);

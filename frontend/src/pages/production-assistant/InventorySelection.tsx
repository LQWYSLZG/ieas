import { TermHelp } from "../../components/TermHelp";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useWorkspaceDatasets, workspace } from "../../platform/workspace/store";
import type { LotImport } from "../inventory-assistant/lots";
import { planningFindings, reconcileStock } from "../../platform/workspace/integrity";
import { Table } from "../inventory-assistant/Table";

type Inventory = { id: string; version: number; data: LotImport & { sourceFiles: File[] } };

type Selection = { id: string; version: number };
let selectedSnapshot: Selection | undefined;
const subscribers = new Set<() => void>();
function setSelection(next?: Selection) {
  selectedSnapshot = next;
  subscribers.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}
workspace.subscribe(event => {
  if (event === "clear" || !workspace.list().some(entry => entry.kind === "inventory-lots")) setSelection();
});
export function useSelectedLotDataset() {
  const selection = useSyncExternalStore(subscribe, () => selectedSnapshot);
  useWorkspaceDatasets();
  return selection && workspace.select("inventory-lots", selection);
}
export function InventorySelection({ children, fallback }: { fallback?: ReactNode; children: (inventory: Inventory) => ReactNode }) {
  const labelId = useId();
  const datasets = useWorkspaceDatasets();
  const options = datasets.filter(dataset => dataset.kind === "inventory-lots");
  const selection = useSyncExternalStore(subscribe, () => selectedSnapshot);
  const current = selection && workspace.select("inventory-lots", selection);
  const plan = datasets.find(dataset => dataset.kind === "production");
  const summary = datasets.find(dataset => dataset.kind === "inventory");
  const findings = current ? [...reconcileStock(current.data, summary?.kind === "inventory" ? summary.data : undefined),
    ...(plan?.kind === "production" ? planningFindings(plan.data, current.data) : [])] : [];
  return <>
    <section className="pp-snapshot" aria-label="Planning inventory source">
      <div className="production-scenario">
        <div className="sc-field"><span id={labelId}><TermHelp term="Inventory Snapshot"/></span>
          <select aria-labelledby={labelId} value={current ? JSON.stringify([current.id, current.version]) : ""} onChange={event => {
            const selected = options.find(dataset => JSON.stringify([dataset.id, dataset.version]) === event.target.value);
            setSelection(selected && { id: selected.id, version: selected.version });
          }}>
            <option value="">Select Inventory Snapshot</option>
            {options.map(dataset => <option key={dataset.id} value={JSON.stringify([dataset.id, dataset.version])}>
              {dataset.data.sourceFiles?.[0]?.name ?? dataset.name} · Version {dataset.version}
            </option>)}
          </select>
        </div>
        <div className="production-actions"><Link to="/production-assistant?view=materials-lots">Open Material Lots</Link></div>
      </div>
      {!options.length && <div className="production-actions"><Link to="?view=data">Import Lot Snapshot</Link></div>}
      {selection && !current && <p role="status">The selected inventory changed or was removed. Select a current snapshot.</p>}
    </section>
    {!!findings.length && <><p role="alert">Resolve the shared data findings before planning.</p><Table compact title="Shared Data Checks" rows={findings} /></>}
    {current && !findings.length ? <div key={`${current.version}:${summary?.version ?? 0}:${plan?.version ?? 0}`}>{children(current)}</div> : fallback}
  </>;
}

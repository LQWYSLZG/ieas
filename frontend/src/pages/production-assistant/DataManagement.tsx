import { DataReset } from "../../components/DataReset";
import { PlanningGuide } from "./PlanningGuide";
import { useEffect, useState } from 'react';
import { usePlanningImport } from '../../platform/importers/usePlanningImport';
import { useWorkspaceDatasets, workspace } from '../../platform/workspace/store';
import { planningFindings, reconcileStock } from '../../platform/workspace/integrity';
import { Table } from '../inventory-assistant/Table';
import { ToolIcon } from '../inventory-assistant/ToolIcon';
import MatchaExample from './MatchaExample';

export default function DataManagement({ onReset }: { onReset: () => void }) {
  const [sampleVersion, setSampleVersion] = useState(0);
  const datasets = useWorkspaceDatasets();
  const imports = datasets.filter(row => row.kind === 'production' || row.kind === 'inventory-lots');
  const plan = datasets.find(row => row.kind === 'production');
  const lots = datasets.find(row => row.kind === 'inventory-lots');
  const summary = datasets.find(row => row.kind === 'inventory');
  const { load, cancel, busy, error, clearError } = usePlanningImport();
  const [help, setHelp] = useState(false), [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<string[]>();
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function confirmRemoval() {
    if (!removing) return;
    cancel();
    removing.forEach(id => workspace.remove(id));
    setRemoving(undefined);
    clearError();
    setHelp(false);
    setNotice('Production Planning data removed successfully.');
  }

  const findings = lots?.kind === 'inventory-lots' ? [
    ...reconcileStock(lots.data, summary?.kind === 'inventory' ? summary.data : undefined),
    ...(plan?.kind === 'production' ? planningFindings(plan.data, lots.data) : []),
  ] : [];
  return <>
    <section className="sc-panel sc-import" aria-label="Planning data imports">
      <div className="sc-file-area">
        <div className="sc-upload-actions">
          <label className="sc-upload">Upload Files<input type="file" accept=".xlsx,.xls,.csv" multiple disabled={busy}
            aria-label="Upload Planning Files" aria-describedby="planning-formats" onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = '';
              if (files.length) { setHelp(false); setRemoving(undefined); setNotice(''); void load(files); }
            }} /></label>
          <DataReset app="Production Planning" icon="/icons/production-assistant.svg"
            impact="This clears production plans, material lots, receipts and their planning results."
            onReset={() => {
              cancel();
              setSampleVersion(version => version + 1);
              imports.forEach(row => workspace.remove(row.id));
              setRemoving(undefined); clearError(); setNotice(''); setHelp(false);
              onReset();
            }} />
          <button type="button" className="sc-help-toggle" aria-expanded={help} aria-controls="planning-help" onClick={() => setHelp(!help)}>HELP</button>
        </div>
        <small id="planning-formats">Excel (.xlsx, .xls) or CSV · Select multiple files if needed</small>
      </div>
      {removing && <div className="sc-panel production-confirm" role="group" aria-label="Confirm Planning Data Removal">
        <p>Remove {imports.filter(row => removing.includes(row.id)).map(row => row.name).join(' and ')}? Dependent planning results will be withdrawn. Other datasets stay available.</p>
        <div className="production-actions">
          <button type="button" className="production-primary" onClick={confirmRemoval}>Remove Selected Data</button>
          <button type="button" autoFocus onClick={() => setRemoving(undefined)}>Cancel</button>
        </div>
      </div>}
      <div id="planning-help" className="sc-upload-help" hidden={!help}>
        <h2>File Requirements</h2>
        <PlanningGuide />
        <details className="sc-quality-details"><summary>Import Rules</summary>
          <p>Use exact item IDs, locations and units across files. For a component with its own recipe that is independently supplied from stock or receipts, set the optional Component Supply column to Stocked. Nested production formulas are unsupported. No name matching or unit conversion is inferred.</p>
          <p>Dates must be YYYY-MM-DD or Excel dates. Format IDs as text. Replace formulas with verified values. All lots must share one snapshot date.</p>
          <p>Expiry Required defaults to Yes. Use No with a blank Use By date only for verified non-expiring material. QC must be Released, Hold, Pending, Rejected or Unknown.</p>
          <p>Production: 8 MB, 5,000 rows per sheet. Lots: 5 MB, 10,000 rows per sheet. Both: 64 columns. A failed batch leaves current imports unchanged; a successful import replaces only the included dataset types.</p>
          <p>Stock summaries are control totals, never extra supply. Overlapping stock summaries need matching Snapshot Date, item, location, unit and on-hand quantity. Expected receipts remain conditional; planned production is not counted as physical stock.</p>
          <p>QC and expiry values come from the lot source. Re-import a corrected snapshot when they change. Analysis does not change stock, record consumption or approve a release.</p>
        </details>
        <div className="sc-help-settings">
          <MatchaExample key={sampleVersion} load={async files => { setHelp(false); await load(files); }}
            disabled={busy || imports.length > 0} hasImports={imports.length > 0} />
        </div>

      </div>
      {busy && <div className="production-actions"><span role="status">Reading Files…</span><button type="button" onClick={cancel}>Cancel Import</button></div>}
      {error && <p role="alert" className="production-error">{error}</p>}
      {notice && <div className="sc-reset-toast" role="status">
        <ToolIcon tool="check" /><strong>{notice}</strong>
      </div>}
      {!!imports.length && <ul className="sc-imported-files" aria-label="Imported Planning Files">
        {imports.map(row => <li className="sc-loaded-file" key={row.id}><span>{row.data.sourceFiles[0]?.name} · {row.name} · Version {row.version}</span>
        <div className="production-actions"><button type="button" onClick={() => { setNotice(''); setRemoving([row.id]); }}>Remove File</button></div>
        </li>)}
      </ul>}
    </section>
    {!!imports.length && <section className="sc-panel sc-quality"><h2>Data Readiness</h2>
      <dl className="pp-readiness">
        <div><dt>Production Workbook</dt><dd>{plan?.kind === 'production' ? `${plan.data.schedule.length} scheduled orders · ${plan.data.boms.length} recipes` : 'Awaiting workbook'}</dd></div>
        <div><dt>Inventory Snapshot</dt><dd>{lots?.kind === 'inventory-lots' ? `${lots.data.lots.length} lots · ${lots.data.snapshotDate}` : 'Awaiting lot balances'}</dd></div>
      </dl>
      {!plan && <p>Upload a production workbook to calculate requirements.</p>}
      {!lots && <p>Upload lot balances for net material and feasibility checks.</p>}
      {!!findings.length && <p role="alert">Resolve the shared data findings before planning.</p>}
      {!findings.length && lots && plan && <p>Shared data checks passed. Select this inventory snapshot in the planning tool.</p>}
      {!!findings.length && <Table compact title="Shared Data Checks" rows={findings} />}
    </section>}
  </>;
}

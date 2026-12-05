import { ToolSettings, useToolSetting } from "../platform/workspace/tool-settings";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DatabaseAvatar } from "../components/DatabaseAvatar";
import { WorkspaceSidebar } from "../components/WorkspaceSidebar";
import { useWorkspaceDatasets, workspace } from "../platform/workspace/store";
import { COLUMNS_PER_PAGE, ROWS_PER_PAGE, type WorkbookPreview } from "./workbook-preview";
import "./inventory-assistant/workspace.css";
import "./DatasetManager.css";

function SourcePreview({ file }: { file: File }) {
  const worker = useRef<Worker>();
  const [preview, setPreview] = useState<WorkbookPreview>();
  const [error, setError] = useState("");
  const [position, setPosition] = useToolSetting("preview", {sheet:"", row:0, col:0}, file);
  const {row, col} = position;
  const initialPosition = useRef(position);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const pageWorker = new Worker(new URL("./workbook-preview.worker.ts", import.meta.url), { type: "module" });
    worker.current = pageWorker;
    pageWorker.onmessage = ({ data }: MessageEvent<WorkbookPreview | { error: string }>) => {
      if ("error" in data) setError(data.error);
      else setPreview(data);
      setBusy(false);
    };
    pageWorker.onerror = () => {
      setError("This workbook could not be displayed.");
      setBusy(false);
    };
    const initial = initialPosition.current;
    pageWorker.postMessage({ type: "open", file, sheet: initial.sheet, rowOffset: initial.row, colOffset: initial.col });
    return () => pageWorker.terminate();
  }, [file]);

  function page(sheet: string, rowOffset: number, colOffset: number) {
    setBusy(true);
    setPosition({sheet, row: rowOffset, col: colOffset});
    worker.current?.postMessage({ type: "page", sheet, rowOffset, colOffset });
  }

  if (error) return <p role="alert">{error}</p>;
  if (!preview) return <p role="status">Opening workbook…</p>;
  return (
    <section className="database-preview" aria-label="Source workbook" aria-busy={busy}>
      <div className="dataset-actions">
        <label>Worksheet <select value={preview.sheet} disabled={busy} onChange={event => page(event.target.value, 0, 0)}>
          {preview.sheets.map(sheet => <option key={sheet}>{sheet}</option>)}
        </select></label>
        {!!preview.rows.length && <>
          <button disabled={busy || row === 0} onClick={() => page(preview.sheet, row - ROWS_PER_PAGE, col)}>Previous rows</button>
          <button disabled={busy || row + ROWS_PER_PAGE >= preview.rowCount} onClick={() => page(preview.sheet, row + ROWS_PER_PAGE, col)}>Next rows</button>
          <button disabled={busy || col === 0} onClick={() => page(preview.sheet, row, col - COLUMNS_PER_PAGE)}>Previous columns</button>
          <button disabled={busy || col + COLUMNS_PER_PAGE >= preview.colCount} onClick={() => page(preview.sheet, row, col + COLUMNS_PER_PAGE)}>Next columns</button>
        </>}
      </div>
      {preview.rows.length ? <div className="database-grid" tabIndex={0} aria-label="Workbook cells">
        <table>
          <caption className="suite-sr-only">Source cells in {preview.sheet}</caption>
          <thead><tr><th scope="col">Row</th>{preview.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
          <tbody>{preview.rows.map((cells, i) => <tr key={preview.firstRow + i}>
            <th scope="row">{preview.firstRow + i}</th>
            {cells.map((cell, index) => <td key={preview.columns[index]}>{cell}</td>)}
          </tr>)}</tbody>
        </table>
      </div> : <p>This worksheet is empty.</p>}
    </section>
  );
}

export default function DatasetManager() {
  return <ToolSettings app="database"><DatabaseFiles /></ToolSettings>;
}

function DatabaseFiles() {
  const datasets = useWorkspaceDatasets();
  const [selectedKey, setSelectedKey] = useToolSetting<string | undefined>("selected-file", undefined);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState<string>();
  const files = datasets.flatMap(dataset => (dataset.data.sourceFiles ?? []).map((file, index) => ({
    dataset, file, key: `${dataset.id}:${dataset.version}:${index}`,
  })));
  const selected = files.find(entry => entry.key === selectedKey);
  const removal = datasets.find(entry => entry.id === removing);
  const impact = (kind: string) => kind === "inventory-lots" ? "Material Planning and Recovery Scenarios will require a current lot snapshot."
    : kind === "production" ? "Production schedules, BOM, capacity, material requirements and feasibility results will be withdrawn."
    : kind === "inventory" ? "Inventory analysis will clear and shared stock reconciliation checks will update."
    : "The imported factory layout and dependent simulation results will clear.";

  return (
    <div className="assistant-page sc-workspace sc-app-shell dataset-manager">
      <WorkspaceSidebar title={<>Database<br />Management</>} icon={<DatabaseAvatar />} label="Database Management files">
        <ul className="database-files" aria-label="Imported source files">
          {files.map(entry => <li key={entry.key}>
            <button type="button" aria-current={selectedKey === entry.key ? "true" : undefined} onClick={() => setSelectedKey(entry.key)}>
              {entry.file.name}
            </button>
          </li>)}
        </ul>
      </WorkspaceSidebar>
      <div className="sc-workspace-inner">
        <header><h1>Database Management</h1></header>
        <div className="dataset-actions">
          <Link to="/inventory-assistant/data">Inventory Imports</Link>
          <Link to="/operations-assistant">Manufacturing Imports</Link>
          <Link to="/production-assistant?view=data">Production Imports</Link>
          <button type="button" onClick={() => setConfirmClear(true)} disabled={confirmClear}>Clear All</button>
        </div>
        {confirmClear && (
          <div className="dataset-confirm" role="group" aria-label="Confirm clear all">
            <p>Clear every imported dataset and Inventory example from this tab? All dependent app results will be withdrawn.</p>
            <button type="button" onClick={() => {
              workspace.clear();
              setConfirmClear(false);
              setNotice("Shared data cleared.");
            }}>Clear All Data</button>
            <button type="button" onClick={() => setConfirmClear(false)}>Cancel</button>
          </div>
        )}
        <div role="status">{notice}</div>
        {removal && <div className="dataset-confirm" role="group" aria-label="Confirm Import Removal">
          <p>Remove {removal.name} ({(removal.data.sourceFiles?.length ?? 0)} source file{(removal.data.sourceFiles?.length ?? 0) === 1 ? "" : "s"})? {impact(removal.kind)} Other datasets stay available.</p>
          {(removal.data.sourceFiles?.length ?? 0) > 1 && <p>To remove only one Inventory source file, use Inventory Data Management.</p>}
          <button type="button" onClick={() => { workspace.remove(removal.id); setRemoving(undefined); setSelectedKey(undefined); setNotice(`${removal.name} removed. Dependent results updated.`); }}>Remove Selected Import</button>
          <button type="button" onClick={() => setRemoving(undefined)}>Cancel</button>
        </div>}
        {selected ? <>
          <h2>{selected.file.name}</h2>
          <p>{selected.dataset.name} · Version {selected.dataset.version} · Imported {selected.dataset.importedAt}</p>
          {selected.dataset.kind === "inventory-lots" && <p>Inventory Snapshot: {selected.dataset.data.snapshotDate} · Shared with Production Planning</p>}
          <button type="button" onClick={() => {
            setRemoving(selected.dataset.id);
          }}>Remove Import{(selected.dataset.data.sourceFiles?.length ?? 0) > 1 ? " (All Files)" : ""}</button>
          <SourcePreview key={selected.key} file={selected.file} />
        </> : <p>{files.length ? "Select a file to view its source worksheets." : "No imported files in this tab."}</p>}
      </div>
    </div>
  );
}

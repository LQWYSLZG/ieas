import { DetailButton, SheetDialog, RecordFields } from "../inventory-assistant/Worksheet";
import type { Row } from "../inventory-assistant/workbook";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import { focusedMaterial, orderLink } from "./order-focus";
import { TermHelp } from "../../components/TermHelp";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ToolIcon } from "../inventory-assistant/ToolIcon";
import { useWorkspaceDatasets, workspace } from "../../platform/workspace/store";
import { evaluateLots, lotImportId, type LotImport } from "../inventory-assistant/lots";
import { Table } from "../inventory-assistant/Table";
import "./materials-views.css";

const bucketKey = (row: {sku:string;location:string;unit:string}) => JSON.stringify([row.sku, row.location, row.unit]);
const qty = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 3 });

export function MaterialsLots() {
  const [params] = useSearchParams();
  const focus = focusedMaterial(params);
  const entry = useWorkspaceDatasets().find(dataset => dataset.id === lotImportId);
  const current = entry && workspace.select("inventory-lots", entry);
  if (!current) return <section className="sc-panel sc-empty-tool">
    <h2>Add Data To Get Started</h2>
    <Link className="sc-empty-tool-action" to="/production-assistant?view=data"><ToolIcon tool="data" />Data Management</Link>
  </section>;
  if (params.has("component") && !focus) return <p role="status">The linked production plan has changed. <Link to="?view=materials-lots">Open Current Lots</Link></p>;
  return <LotView key={current.version+":"+params} focus={focus} data={current.data} source={current.data.sourceFiles[0]?.name ?? current.name} />;
}

export function LotView({data, source, focus}: {data: LotImport; source: string; focus?: ReturnType<typeof focusedMaterial>}) {
  const [date, setDate] = useToolSetting(["MaterialsLots.date", focus?.order, focus?.sku, focus?.unit], focus?.date ?? data.snapshotDate);
  const [selected, setSelected] = useToolSetting(["MaterialsLots.selected", focus?.order, focus?.sku, focus?.unit], focus ? bucketKey({sku:focus.sku,location:focus.site,unit:focus.unit}) : "");
  const choices = useMemo(() => {
    const groups = new Map<string, {sku: string; location: string; unit: string}>();
    for (const row of [...data.lots, ...data.receipts]) groups.set(bucketKey(row), row);
    if (focus) { const target={sku:focus.sku, location:focus.site, unit:focus.unit}; groups.set(bucketKey(target),target); }
    return [...groups.values()].sort((a,b) => a.sku.localeCompare(b.sku) || a.location.localeCompare(b.location) || a.unit.localeCompare(b.unit));
  }, [data,focus]);
  const earliestAtSnapshot = useMemo(() => evaluateLots(data, data.snapshotDate)
    .filter(lot => lot.available > 0 && lot.useBy)
    .sort((a,b) => a.useBy!.localeCompare(b.useBy!))[0], [data]);
  const current = choices.find(row => bucketKey(row) === selected) ?? earliestAtSnapshot ?? choices[0];
  const key = current && bucketKey(current);
  const lots = useMemo(() => evaluateLots(data,date), [data,date]);
  const [record,setRecord] = useState<Row>();
  if (!current) return <p>No material records.</p>;
  const scoped = lots.filter(lot => bucketKey(lot) === key);
  const receipts = [...data.receipts].filter(row => bucketKey(row) === key).sort((a,b) => a.expected.localeCompare(b.expected));
  const onHand = scoped.reduce((sum,lot) => sum + lot.onHand, 0);
  const eligible = scoped.reduce((sum,lot) => sum + lot.available, 0);
  const reserved = scoped.reduce((sum,lot) => sum + lot.reserved, 0);
  const categories = [
    {name:"Eligible", amount:eligible, color:"var(--pp-eligible)"},
    {name:"Reserved", amount:reserved, color:"var(--pp-reserved)"},
    {name:"Other Ineligible", amount:Math.max(0, onHand - eligible - reserved), color:"var(--pp-unusable)"},
  ];
  const earliest = scoped.find(lot => lot.available > 0 && lot.useBy);
  const validDate = Boolean(date && date >= data.snapshotDate);
  return <div className="pp-material-view pp-desk">
    {focus && <Link to={orderLink("mrp",focus.order)}>Return to Material Planning · {focus.order}</Link>}
    <aside className="sc-panel pp-rail"><h2>Lot Selection</h2>
      <div className="pp-material-toolbar">
        <label>Material · Site · Unit<select value={key} onChange={event => setSelected(event.target.value)}>
          {choices.map(row => <option key={bucketKey(row)} value={bucketKey(row)}>{row.sku} · {row.location} · {row.unit}</option>)}
        </select></label>
        <label>Planned Use Date<input type="date" min={data.snapshotDate} value={date} onChange={event => setDate(event.target.value)} /></label>
      </div>
      <p className="pp-source-line">Snapshot {data.snapshotDate} · {source}</p>
    </aside><section className="sc-panel">
      {!validDate ? <p role="alert">Choose a use date on or after the snapshot date.</p> : <>
        <div className="pp-stock-head"><h2><TermHelp term="Lot Availability"/></h2><span>{qty(onHand)} {current.unit} on hand</span></div>
        <div className="pp-stock-bar" aria-hidden="true">{categories.map(c => c.amount > 0 && <span key={c.name} style={{background:c.color, flexGrow:c.amount}} />)}</div>
        <dl className="pp-stock-legend">{categories.map(c => <div key={c.name}><dt><i style={{background:c.color}} />{c.name}</dt><dd>{qty(c.amount)} {current.unit}</dd></div>)}</dl>
        {earliest && <p className="pp-expiry-note">First eligible expiry <strong>{earliest.useBy}</strong> · {earliest.id} · {qty(earliest.available)} {earliest.unit}</p>}
        {!!scoped.length && <Table compact title="Lots At This Site" columns={["Lot","Use By","Eligible","Unit","Decision"]} review={setRecord} rows={scoped.map(lot=>({
          Lot:lot.id,"Use By":lot.useBy ?? (lot.expiryRequired===false?"Non-expiring":"Missing"),Eligible:lot.available,Unit:lot.unit,Decision:lot.reason,
          "On Hand":lot.onHand,Reserved:lot.reserved,QC:lot.qc,Material:lot.sku,Site:lot.location,Worksheet:lot.source.sheet,Row:lot.source.row
        }))}/>}
        {!scoped.length && <p>No on-hand lot recorded for this material at this site.</p>}
      </>}
    {validDate && <div className="pp-actions">
      {!!receipts.length && <DetailButton title="Expected Receipts"><Table title="Expected Receipts" compact rows={receipts.map(receipt => ({
        Receipt: receipt.id, Status: receipt.status, Quantity: receipt.quantity, Unit: receipt.unit, "Expected Date": receipt.expected,
        Timing: receipt.expected < data.snapshotDate ? "Overdue at snapshot" : receipt.expected <= date ? "Due by use date" : "Due after use date",
        SKU: receipt.sku, Location: receipt.location, "Planned Use Date": date, Source: source, Worksheet: receipt.source.sheet, Row: receipt.source.row,
      }))} /></DetailButton>}
      <DetailButton title="All Lot Records" label={`All Lot Records (${lots.length})`}><Table title="Lot Eligibility" rows={lots.map(lot => ({
        SKU: lot.sku, Location: lot.location, Lot: lot.id, Unit: lot.unit, "On Hand": lot.onHand, Reserved: lot.reserved,
        "Use By": lot.useBy, QC: lot.qc, "Expiry Required": lot.expiryRequired === false ? "No" : "Yes", "Eligible Quantity": lot.available,
        Decision: lot.reason, "Snapshot Date": data.snapshotDate, "Planned Use Date": date, Source: source, Worksheet: lot.source.sheet, Row: lot.source.row,
      }))} /></DetailButton>
    </div>}
    {record && <SheetDialog title={String(record.Lot)} close={()=>setRecord(undefined)}><RecordFields row={record}/></SheetDialog>}
    </section>
  </div>;
}

import { materialLotLink, orderLink } from "./order-focus";
import { useState } from "react";
import { SheetDialog } from "../inventory-assistant/Worksheet";
import { Table } from "../inventory-assistant/Table";
import { Link } from "react-router-dom";
import type { planMaterials } from "./mrp";
import "./decision-views.css";

export type RequirementLine = ReturnType<typeof planMaterials>["ledger"][number];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

export function CoverageBar({ line }: { line: RequirementLine }) {
  const segments = [
    { key: "released", label: "Released", amount: line.fromLots },
    { key: "receipt", label: "Due receipts", amount: line.fromReceipts },
    { key: "gap", label: "Short", amount: line.shortage },
  ];
  return <div className="pp-coverage">
    <div className="pp-coverage-track" aria-hidden="true">
      {segments.map(segment => segment.amount > 0 && <span key={segment.key} className={"pp-" + segment.key}
        style={{ width: (100 * segment.amount / line.gross) + "%" }} />)}
    </div>
    <div className="pp-coverage-key">{segments.map(segment =>
      <span key={segment.key}><i className={"pp-" + segment.key} />{segment.label} <b>{number.format(segment.amount)} {line.unit}</b></span>
    )}</div>
  </div>;
}

export function ShortageList({ lines, source, recoveryLinks = false, title = "Material Shortages" }: {
  lines: RequirementLine[]; source: string; recoveryLinks?: boolean; title?: string;
}) {
  const [selected, setSelected] = useState<RequirementLine>();
  const rows = lines.map(line => ({
    Component:line.component, Order:line.order, Site:line.site, "Need Date":line.date,
    Shortage:line.shortage, Unit:line.unit, Required:line.gross,
    "Released Lots":line.fromLots, "Due Receipts":line.fromReceipts,
  }));
  const lotLink = selected && recoveryLinks && materialLotLink(selected.order,selected.component);
  return <>
    <Table compact title={title} rows={rows} columns={["Component","Order","Site","Need Date","Shortage","Unit"]}
      review={row => setSelected(lines.find(line=>line.order===row.Order && line.component===row.Component))}/>
    {selected && <SheetDialog title={selected.component+" · "+selected.order} close={()=>setSelected(undefined)}>
      <p>{selected.site} · {selected.date} · <strong>{number.format(selected.shortage)} {selected.unit} short</strong></p>
      <CoverageBar line={selected}/>
      <p>Required {number.format(selected.gross)} {selected.unit} · {selected.source.sheet} row {selected.source.row}</p>
      {!!selected.allocations.length && <Table compact title="Supply Allocation" rows={selected.allocations.map(a=>({
        Supply:a.supply.id,Type:a.kind,Quantity:a.quantity,Unit:selected.unit,File:source,Worksheet:a.supply.source.sheet,Row:a.supply.source.row
      }))}/>}
      <div className="production-actions">{lotLink && <Link to={lotLink}>Check Lot Availability</Link>}
        {recoveryLinks && <Link to={orderLink("feasibility", selected.order)}>Compare Recovery</Link>}</div>
    </SheetDialog>}
  </>;
}

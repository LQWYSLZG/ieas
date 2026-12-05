import { DetailButton } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import PurchaseWindow from "./PurchaseWindow";
import { focusedOrder, orderParams } from "./order-focus";
import { InventorySelection } from "./InventorySelection";
import { useSearchParams } from "react-router-dom";
import { ShortageList } from "./MaterialCoverage";
import { useEffect, useMemo } from "react";
import { type LotImport } from "../inventory-assistant/lots";
import { Table } from "../inventory-assistant/Table";
import { planMaterials } from "./mrp";
import type { ProductionPlan } from "./planning";

export default function MaterialRequirements({ plan }: { plan: ProductionPlan }) {
  return <InventorySelection>{stock =>
    <NettingResults plan={plan} stock={stock.data} source={stock.data.sourceFiles[0].name} />
  }</InventorySelection>;
}

function NettingResults({ plan, stock, source }: { plan: ProductionPlan; stock: LotImport; source: string }) {
  const result = useMemo(() => planMaterials(plan, stock), [plan, stock]);
  const [params, setParams] = useSearchParams();
  const [rememberedOrder, rememberOrder] = useToolSetting("MaterialRequirements.order", "");
  const orderId = params.has("batch") ? focusedOrder(params) : rememberedOrder;
  useEffect(() => {
    if (params.has("batch")) rememberOrder(focusedOrder(params));
  }, [params, rememberOrder]);
  const ledger = result.ledger.filter(line => !orderId || line.order === orderId);
  const gaps = ledger.filter(line => line.shortage > 0);
  const excluded = result.excluded.filter(line => !orderId || line.order === orderId);
  const purchases = result.purchases.filter(purchase => !orderId || gaps.some(line =>
    line.date === purchase.requirement.date && line.component === purchase.requirement.component &&
    line.site === purchase.requirement.site && line.unit === purchase.requirement.unit));
  const allocations = ledger.flatMap(row => row.allocations.map(({ supply, kind, quantity }) => ({
    "Use Date": row.date, Site: row.site, "Order ID": row.order, Component: row.component,
    Unit: row.unit, "Supply Type": kind, "Supply ID": supply.id,
    "Use By / Arrival": supply.date === "9999-12-31" ? "Non-expiring" : supply.date, Allocated: quantity,
    "Supply Source": `${source} · ${supply.source.sheet} · Row ${supply.source.row}`,
  })));
  return <div className="pp-desk">
    <aside className="sc-panel pp-rail"><h2>Planning Scope</h2>
      <div className="pp-material-toolbar">
        <label>Production Order<select value={orderId} onChange={event => {
          rememberOrder(event.target.value);
          setParams(orderParams(params, event.target.value));
        }}>
          <option value="">All Orders</option>
          {orderId && !plan.schedule.some(row => row.id === orderId) && <option value={orderId}>{orderId} (unavailable)</option>}
          {plan.schedule.map(row => <option key={row.id} value={row.id}>{row.id} · {row.sku}</option>)}
        </select></label>
      </div>
    <DetailButton title="Planning Basis And Source Rows">
    <section className="sc-panel">
      <h2>Planning Basis</h2>
      <p>Inventory snapshot {stock.snapshotDate} · {source}</p>
      <p>Firm orders that pass schedule checks enter netting in site-local date order. Confirmed receipts are projected supply subject to receipt and QC release.</p>
      <div>
        <h3>Calculation Rules</h3>
        <p>Exact material, site and unit matches are required. Demand rounds up to 0.001 units per order. Released, unreserved lots are issued earliest-expiry first, with explicitly non-expiring lots last, then confirmed receipts due by the use date. Other sites and units are excluded without transfer or conversion. Orders on the same date are sequenced by order ID.</p>
        <p>Purchase suggestions use calendar days from the snapshot and the capacity declared per delivery. Each date is evaluated independently. Carryover of purchase pack surplus requires a known use-by date.</p>
      </div>
    </section>
    {ledger.length ? <Table title="Time-Phased Requirements" compact rows={ledger.map(row => ({
      "Use Date": row.date, Site: row.site, "Time Zone": row.timeZone, "Order ID": row.order,
      Component: row.component, Unit: row.unit, Gross: row.gross, "Released Lots": row.fromLots,
      "Expected Receipts": row.fromReceipts, "Projected Shortage": row.shortage,
      "BOM Source": `${row.source.sheet} · Row ${row.source.row}`,
    }))} /> : <section className="sc-panel"><h2>No Eligible Firm Requirements</h2></section>}
    {!!allocations.length && <Table title="Supply Allocation" compact rows={allocations} />}
    </DetailButton>
    {!!purchases.length && <DetailButton title="Purchase Review"><Table title="Purchase Review By Material, Site And Date" compact rows={purchases.map(row => ({
      "Need Date": row.requirement.date, Site: row.requirement.site, Component: row.requirement.component,
      Unit: row.requirement.unit, Shortage: row.quantity, Supplier: row.term?.supplier ?? null,
      "Latest Order Date": row.orderBy, "Pack-Rounded Need": row.candidate,
      "Suggested Quantity": row.findings.length ? null : row.candidate,
      Decision: row.findings.join("; ") || "Review Suggestion",
      "Terms Source": row.term && `${row.term.source.sheet} · Row ${row.term.source.row}` || null,
    }))} /></DetailButton>}
    {!!purchases.length && <PurchaseWindow orderId={orderId} key={orderId} rows={purchases} all={result.purchases} snapshot={stock.snapshotDate} />}
    {!!excluded.length && <DetailButton title={`Excluded Orders (${excluded.length})`}><Table title="Orders Excluded From Netting" compact rows={excluded.map(row => ({
      "Order ID": row.order, "Production Date": row.date, Reason: row.reason,
    }))} /></DetailButton>}
    </aside><section className="sc-panel">
      {gaps.length > 0 ? <ShortageList title="Shortages By Need Date" key={orderId} lines={gaps} source={source} recoveryLinks /> :
        <><h2>Shortages By Need Date</h2><p>{ledger.length ? "All assessed material requirements are covered by released lots or on-time confirmed receipts." :
          excluded.length ? "Open Excluded Orders to review why these orders were omitted." : "No requirements in the selected scope."}</p></>}

    </section>
  </div>;
}

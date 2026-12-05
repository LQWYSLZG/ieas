import { SheetDialog } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import { focusedOrder, focusedSlot, orderLink, orderParams, slotLink } from "./order-focus";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { LotImport } from "../inventory-assistant/lots";
import { Table } from "../inventory-assistant/Table";
import { InventorySelection } from "./InventorySelection";
import { analyzePlan, type ProductionPlan } from "./planning";
import { compareRecovery, type FeasibilityResult } from "./feasibility";
import "./board.css";

type BoardProps = { plan: ProductionPlan; actions?: ReactNode };
type Assessment = FeasibilityResult["baseline"];
type Load = ReturnType<typeof analyzePlan>["capacity"][number];
type Batch = ReturnType<typeof analyzePlan>["checks"][number];
const quantity = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const showDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayLabel = (iso: string) => showDay.format(new Date(iso + "T12:00:00Z"));
const cellKey = (site: string, date: string) => JSON.stringify([site, date]);
const pageSize = 4;

function scheduleLabel(batch: Batch) {
  if (batch.issues.length) return "Schedule Blocked";
  return batch.line.status === "firm" ? "Schedule Valid" : "Tentative Booking";
}

function CapacityLoad({ load }: { load: Load }) {
  const { slot, firm, tentative, remaining } = load;
  const booked = firm + tentative;
  const denominator = Math.max(slot.capacity, booked, 1);
  return <div className="pp-load" data-over={remaining < 0}>
    <div className="pp-load-label"><strong>{slot.id}</strong><span>{slot.status}</span></div>
    <div className="pp-load-track" aria-hidden="true">
      <span style={{ width: (firm / denominator * 100) + "%" }} />
      <i style={{ width: (tentative / denominator * 100) + "%" }} />
    </div>
    <strong>{quantity.format(booked)} / {quantity.format(slot.capacity)} {slot.unit}</strong>
    <span>{quantity.format(firm)} firm · {quantity.format(tentative)} tentative</span>
    <span>{slot.status === "unavailable" ? "Slot unavailable" :
      quantity.format(Math.abs(remaining)) + " " + slot.unit + (remaining < 0 ? " over capacity" : " available")}</span>
  </div>;
}

function BatchDetails({ batch, assessment }: { batch: Batch; assessment?: Assessment }) {
  const id = batch.line.id;
  const material = assessment?.orders.find(row => row["Order ID"] === id);
  const shortage = assessment?.net.ledger.filter(row => row.order === id && row.shortage > 0);
  return <section className="sc-panel pp-batch-details" aria-label="Selected batch">
    <header><strong>Batch Details</strong><span>{batch.line.sku} · {batch.line.revision}</span></header>
    <dl>
      <div><dt>Production</dt><dd>{batch.line.date} · {batch.line.site}</dd></div>
      <div><dt>Batch Quantity</dt><dd>{quantity.format(batch.line.quantity)} {batch.line.unit}</dd></div>
      {batch.line.destination && <div><dt>Delivery Destination</dt><dd>{batch.line.destination} · {batch.line.transitDays} transit days</dd></div>}
      <div><dt>Schedule</dt><dd>{scheduleLabel(batch)}</dd></div>
      <div><dt>Materials</dt><dd>{material?.Decision ?? "Snapshot Required"}</dd></div>
    </dl>
    {batch.issues.concat(batch.warnings).map(issue => <p key={issue}>{issue}</p>)}
    {material?.Findings && !batch.issues.length && <p>{material.Findings}</p>}
    {!!shortage?.length && <ul className="pp-shortage-list">{shortage.map(row =>
      <li key={row.component}><strong>{row.component}</strong> · {quantity.format(row.shortage)} {row.unit} short</li>)}</ul>}
    {!!batch.gross.length && <div>
      <Table compact title="Batch Requirements" rows={batch.gross.map(row => ({
        Component: row.component.id, Quantity: row.quantity, Unit: row.component.unit,
        Source: row.component.source.sheet + " · Row " + row.component.source.row,
      }))} />
    </div>}
    <div className="production-actions">
      <Link to={orderLink("mrp", id)}>Material Requirements</Link>
      <Link to={slotLink("slots", batch.line.slot, id)}>Check Slot Capacity</Link>
      <Link to={orderLink("bom", id)}>View Batch Recipe</Link>
      <Link to={orderLink("feasibility", id)}>Compare Recovery Options</Link>
    </div>
  </section>;
}

function Calendar({ plan, mode, assessment, actions }: BoardProps & { mode: "schedule" | "capacity"; assessment?: Assessment }) {
  const [params, setParams] = useSearchParams();
  const analysis = useMemo(() => analyzePlan(plan), [plan]);
  const cells = useMemo(() => {
    const groups = new Map<string, Batch[]>();
    for (const batch of analysis.checks) {
      const key = cellKey(batch.line.site, batch.line.date);
      const list = groups.get(key) ?? [];
      list.push(batch);
      groups.set(key, list);
    }
    return groups;
  }, [analysis]);
  const loads = useMemo(() => new Map(analysis.capacity.map(load => [cellKey(load.slot.site, load.slot.date), load])), [analysis]);
  const decisions = useMemo(() => new Map(assessment?.orders.map(row => [row["Order ID"], row.Decision])), [assessment]);
  const records = useMemo(() => [...plan.slots, ...(mode === "schedule" ? plan.schedule : [])], [plan, mode]);
  const sites = useMemo(() => [...new Set(records.map(row => row.site))].sort(), [records]);
  const linkedSlot = focusedSlot(params);
  const [site, setSite] = useToolSetting("Board.site", linkedSlot?.site ?? "");
  const dates = useMemo(() => [...new Set(records.filter(row => !site || site === row.site).map(row => row.date))].sort(), [records, site]);
  const [rememberedOrder, rememberOrder] = useToolSetting("Board.order", "");
  const selected = params.has("batch") ? focusedOrder(params) : rememberedOrder;
  const initial = analysis.checks.find(row => row.line.id === selected)?.line;
  const [start, setStart] = useToolSetting("Board.start", () => Math.max(0, Math.floor(dates.indexOf(linkedSlot?.date ?? initial?.date ?? "") / pageSize) * pageSize));
  const [sitePage, setSitePage] = useToolSetting("Board.sitePage", () => Math.max(0, Math.floor(sites.indexOf(initial?.site ?? "") / pageSize)));
  useEffect(() => {
    if (params.has("batch")) rememberOrder(focusedOrder(params));
  }, [params, rememberOrder]);
  useEffect(() => {
    if (!linkedSlot) return;
    const slotDates = [...new Set(records.filter(row => row.site === linkedSlot.site).map(row => row.date))].sort();
    setSite(linkedSlot.site);
    setStart(Math.max(0, Math.floor(slotDates.indexOf(linkedSlot.date) / pageSize) * pageSize));
    setSitePage(0);
  }, [linkedSlot, records, setSite, setStart, setSitePage]);
  function setSelected(id: string) {
    rememberOrder(id);
    const next = orderParams(params, id);
    next.delete("slot");
    setParams(next, { replace: true, preventScrollReset: true });
  }
  const offset = Math.max(0, Math.min(start, pageSize * Math.floor((dates.length - 1) / pageSize)));
  const dayWindow = dates.slice(offset, offset + pageSize);
  const siteOffset = Math.max(0, Math.min(sitePage * pageSize, pageSize * Math.floor((sites.length - 1) / pageSize)));
  const shownSites = site ? [site] : sites.slice(siteOffset, siteOffset + pageSize);
  const batch = analysis.checks.find(row => row.line.id === selected);
  const [capacityView,setCapacityView] = useToolSetting("Board.capacityView","Calendar");
  const [slotId,setSlotId] = useState("");
  const selectedLoad = analysis.capacity.find(load=>load.slot.id===slotId);
  const [reviewId,setReviewId] = useState("");
  const reviewBatch = mode==="schedule" && reviewId===selected ? batch : undefined;
  const anchor = batch?.line.slot ?? linkedSlot?.id ?? plan.slots.find(row=>(!site||row.site===site)&&dayWindow.includes(row.date))?.id;
  return <>
    <section className="sc-panel pp-board">
    <div className="pp-actions">{actions}
    <nav className="production-actions pp-board-switch" aria-label="Schedule Views">
      <Link aria-current={mode==="schedule"?"page":undefined} to={anchor?slotLink("mps",anchor,selected):"?view=mps"}>Batches</Link>
      <Link aria-current={mode==="capacity"?"page":undefined} to={anchor?slotLink("slots",anchor,selected):"?view=slots"}>Capacity</Link>
    </nav></div>
      {mode==="schedule" && batch && (!shownSites.includes(batch.line.site) || !dayWindow.includes(batch.line.date)) &&
        <button type="button" aria-haspopup="dialog" onClick={()=>setReviewId(batch.line.id)}>Review {batch.line.id}</button>}
      <div className="pp-board-head"><h2>{mode === "capacity" ? "Daily Slot Capacity" : "Batch Schedule"}</h2>
        {mode==="capacity" && <label>View<select value={capacityView} onChange={e=>setCapacityView(e.target.value)}>
          <option>Calendar</option><option>Capacity Exceptions</option></select></label>}
        <label>Site <select value={site} onChange={e => { setSite(e.target.value); setStart(0); setSelected(""); setSitePage(0); }}>
          <option value="">All Sites</option>{sites.map(name => <option key={name}>{name}</option>)}
        </select></label>
      </div>
      {mode==="capacity" && capacityView==="Capacity Exceptions" ? <CapacityExceptions loads={analysis.capacity.filter(load=>(!site || load.slot.site===site) && (load.remaining<0 || load.slot.status==="unavailable"))} review={setSlotId}/> : !dates.length ? <p>No {mode === "capacity" ? "slots" : "batches or slots"} in this plan.</p> : <>
        <div className="pp-dates"><strong>{dayLabel(dayWindow[0])} – {dayLabel(dayWindow[dayWindow.length - 1])} · {dayWindow[dayWindow.length - 1].slice(0, 4)}</strong>
          <div><button type="button" disabled={!offset} onClick={() => { setStart(offset - pageSize); setSelected(""); }}>Earlier Dates</button>
          <button type="button" disabled={offset + pageSize >= dates.length} onClick={() => { setStart(offset + pageSize); setSelected(""); }}>Later Dates</button></div>
        </div>
        {shownSites.map(name => <div key={name} className="pp-site">
          <h3>{name}</h3>
          <div className="pp-days">{dayWindow.map(date => {
            const key = cellKey(name, date);
            const load = loads.get(key);
            const orders = cells.get(key) ?? [];
            return <div className="pp-day" key={date}>
              <time dateTime={date}>{dayLabel(date)}</time>
              {mode === "capacity" && load && <><CapacityLoad load={load} />
                <button type="button" onClick={()=>setSlotId(load.slot.id)}>Review Slot</button>
                <Link className="pp-slot-link" to={slotLink("mps", load.slot.id,
                  orders.some(order => order.line.id === selected) ? selected : "")}>View Slot Schedule</Link></>}
              {mode === "schedule" && orders.map(order => {
                const decision = decisions.get(order.line.id);
                const attention = order.issues.length > 0 || decision === "Material Shortage";
                return <button className="pp-batch" key={order.line.id} type="button" data-attention={attention}
                  aria-haspopup="dialog" aria-pressed={selected === order.line.id} onClick={() => {setSelected(order.line.id);setReviewId(order.line.id);}}>
                  <strong>{order.line.sku}</strong><span>{order.line.id} · {quantity.format(order.line.quantity)} {order.line.unit}</span>
                  <small>{scheduleLabel(order)}</small>{decision && <small>{decision}</small>}
                </button>;
              })}
              {mode === "schedule" && !orders.length && load && <span className="pp-empty">
                {load.slot.status === "unavailable" ? "Slot unavailable" : "Unbooked · " + load.slot.status}
              </span>}
              {!load && (mode === "capacity" || !orders.length) && <span className="pp-empty">No slot</span>}
            </div>;
          })}</div>
        </div>)}
        {!site && sites.length > pageSize && <div className="pp-dates"><span>Sites {siteOffset + 1}–{Math.min(siteOffset + pageSize, sites.length)} of {sites.length}</span><div>
          <button disabled={!siteOffset} onClick={() => { setSitePage(siteOffset / pageSize - 1); setSelected(""); }}>Previous Sites</button>
          <button disabled={siteOffset + pageSize >= sites.length} onClick={() => { setSitePage(siteOffset / pageSize + 1); setSelected(""); }}>More Sites</button>
        </div></div>}
      </>}
    </section>
    {selectedLoad && mode==="capacity" && <SheetDialog title={selectedLoad.slot.id} close={()=>setSlotId("")}>
      <p>{selectedLoad.slot.site} · {selectedLoad.slot.date}</p><CapacityLoad load={selectedLoad}/>
      <Table compact title="Slot Bookings" rows={plan.schedule.filter(row=>row.slot===slotId).map(row=>({Order:row.id,Product:row.sku,Booking:row.status,Quantity:row.quantity,Unit:row.unit}))}/>
      <Link to={slotLink("mps",slotId,"")}>View Slot Schedule</Link>
    </SheetDialog>}
    {reviewBatch && <SheetDialog title={reviewBatch.line.id} close={()=>setReviewId("")}><BatchDetails batch={reviewBatch} assessment={assessment} /></SheetDialog>}
  </>;
}

function CapacityExceptions({loads,review}:{loads:Load[];review:(id:string)=>void}) {
  if (!loads.length) return <p role="status">No overbooked or unavailable slots in the selected scope.</p>;
  return <Table title="Capacity Exceptions" compact review={row=>review(String(row.Slot))} rows={loads.map(({slot,remaining})=>({
    Slot:slot.id,Site:slot.site,Date:slot.date,Status:slot.status,Capacity:slot.capacity,Remaining:remaining,Unit:slot.unit,
  }))}/>;
}

function AssessedSchedule({ plan, stock, actions }: BoardProps & { stock: LotImport }) {
  const assessment = useMemo(() => compareRecovery(plan, stock, { kind: "baseline" }).baseline, [plan, stock]);
  return <Calendar plan={plan} mode="schedule" actions={actions} assessment={assessment} />;
}
export function ScheduleBoard({ plan, actions }: BoardProps) {
  return <InventorySelection fallback={<Calendar plan={plan} mode="schedule" actions={actions} />}>
    {snapshot => <AssessedSchedule plan={plan} stock={snapshot.data} actions={actions} />}
  </InventorySelection>;
}
export function CapacityBoard({ plan }: BoardProps) {
  return <Calendar plan={plan} mode="capacity" />;
}

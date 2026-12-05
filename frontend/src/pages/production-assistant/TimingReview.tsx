import { useToolSetting } from "../../platform/workspace/tool-settings";
import {useMemo, useState} from "react";
import type {LotImport} from "../inventory-assistant/lots";
import {reviewedRequirements} from "../../platform/workspace/requirements";
import {remainingNeed,scheduledSupply} from "./finished-coverage";
import {Table} from "../inventory-assistant/Table";
import {bomKey, type ProductionPlan} from "./planning";
import {compareTiming, timingLots, type RunChange} from "./timing-review";

const number = new Intl.NumberFormat(undefined, {maximumFractionDigits:3});
const lotKey = (lot: {sku:string;location:string;id:string}) => JSON.stringify([lot.sku,lot.location,lot.id]);
type Comparison = ReturnType<typeof compareTiming>;

export default function TimingReview({plan, stock}:{plan:ProductionPlan;stock:LotImport}) {
  const lots = useMemo(() => timingLots(stock), [stock]);
  const [chosenLot, setChosenLot] = useToolSetting("TimingReview.chosenLot", "");
  const lot = lots.find(row => lotKey(row) === chosenLot) ?? lots[0];
  const orders = plan.schedule.filter(row => row.status === "firm");
  const [orderId,setOrderId] = useToolSetting("TimingReview.orderId", "");
  const order = orders.find(row => row.id === orderId) ?? orders[0];
  const [changes,setChanges] = useToolSetting<RunChange[]>("TimingReview.changes", []);
  const [result,setResult] = useToolSetting<Comparison | undefined>("TimingReview.result", undefined);
  const [error,setError] = useState("");
  const reset = () => { setResult(undefined); setError(""); };
  if (!lot) return <section className="sc-panel"><h2>Lot Timing Review</h2><p>No released, unreserved stock with a known future or current use-by date.</p></section>;
  if (!order) return <section className="sc-panel"><h2>Lot Timing Review</h2><p>Add a firm batch to the production schedule.</p></section>;
  const saved = changes.find(row => row.order === order.id);
  const selected: RunChange = saved ?? {order:order.id, sku:order.sku, revision:order.revision, quantity:order.quantity, slot:order.slot};
  const update = (next:Partial<RunChange>) => {
    const changed = {...selected,...next};
    const other = changes.filter(row => row.order !== order.id);
    setChanges(changed.sku===order.sku && changed.revision===order.revision && changed.quantity===order.quantity && changed.slot===order.slot ? other : [...other,changed]);
    reset();
  };
  const recipes = plan.boms.filter(b => b.outputUnit === order.unit);
  const slots = plan.slots.filter(s => s.site===order.site && s.unit===order.unit && s.date>=stock.snapshotDate && s.status==="confirmed");
  function run() {
    try { setResult(compareTiming(plan,stock,changes,lot)); setError(""); }
    catch (failure) { setResult(undefined); setError(failure instanceof Error ? failure.message : "Could not compare the plan."); }
  }
  return <section className="sc-panel pp-material-view">
    <h2>Lot Timing Review</h2>
    <div className="production-scenario">
      <label>Lot To Review<select value={lotKey(lot)} onChange={e => {setChosenLot(e.target.value);reset();}}>
        {lots.map(row => <option key={lotKey(row)} value={lotKey(row)}>{row.id} · {row.sku} · {row.location} · {row.useBy}</option>)}
      </select></label>
      <label>Firm Order<select value={order.id} onChange={e => setOrderId(e.target.value)}>
        {orders.map(row => <option key={row.id} value={row.id}>{row.id} · {row.sku} · {row.date}</option>)}
      </select></label>
    </div>
    <p>{lot.sku} at {lot.location} · {number.format(lot.available)} {lot.unit} released and unreserved on {stock.snapshotDate} · use through {lot.useBy}</p>
    <div className="production-scenario">
      <label>Proposed Recipe<select value={bomKey(selected.sku,selected.revision)} onChange={e => {
        const [sku,revision] = JSON.parse(e.target.value) as [string,string]; update({sku,revision});
      }}>{recipes.map(b => <option key={bomKey(b.sku,b.revision)} value={bomKey(b.sku,b.revision)}>{b.sku} · {b.revision}</option>)}</select></label>
      <label>Proposed Quantity ({order.unit})<input type="number" min="0.001" max="1000000000" step="0.001" value={Number.isFinite(selected.quantity) ? selected.quantity : ""} onChange={e => update({quantity:e.target.valueAsNumber})}/></label>
      <label>Proposed Slot<select value={selected.slot} onChange={e => update({slot:e.target.value})}>
        {!slots.some(s=>s.id===selected.slot) && <option value={selected.slot}>{selected.slot} · select a confirmed slot</option>}
        {slots.map(s => <option key={s.id} value={s.id}>{s.date} · {s.id}</option>)}
      </select></label>
    </div>
    {changes.length > 0 && <ul>{changes.map(c => <li key={c.order}>{c.order} · {c.sku} {c.revision} · {number.format(c.quantity)} {orders.find(row=>row.id===c.order)?.unit} · {c.slot}
      {" "}<button type="button" onClick={() => {setChanges(changes.filter(row => row.order!==c.order));reset();}}>Undo {c.order}</button></li>)}</ul>}
    <div className="production-actions"><button type="button" onClick={run}>Compare Lot Usage</button></div>
    {error && <p role="alert">{error}</p>}
    {result && <>
      <h3>Unallocated Through Use-By</h3>
      <p>{result.proposedLot.remaining === result.originalLot.remaining
        ? "The proposed plan uses the same quantity of the selected lot."
        : `The proposed plan leaves ${number.format(Math.abs(result.proposedLot.remaining - result.originalLot.remaining))} ${lot.unit} ${result.proposedLot.remaining < result.originalLot.remaining ? "less" : "more"} unallocated by ${lot.useBy}.`}</p>
      <div className="production-summary">{([["Baseline",result.originalLot],["Proposed",result.proposedLot]] as const).map(([label,r]) =>
        <div key={label}><span>{label}</span><strong>{number.format(r.remaining)} {lot.unit}</strong>
          <span>{number.format(r.used)} {lot.unit} allocated</span><progress aria-label={label+" lot allocation"} max={lot.available} value={r.used}/></div>)}</div>
      <p>Quantities assume scheduled batches run. Check material shortages, demand for additional output and any co-packer costs before changing the plan.</p>
      <details><summary>Finished Product Delivery Impact</summary>
        {reviewedRequirements().length===0 ? <p>Review a destination requirement in Stock Shortages to compare finished-product coverage.</p> :
        <Table compact title="Peak Delivery Shortfall" rows={reviewedRequirements().map(need=>{
          const base=scheduledSupply(plan,need),candidate=scheduledSupply(result.draft.plan,need);
          const overlap=need.totalInbound>0&&(base.length>0||candidate.length>0);
          const before=remainingNeed(need,base,0),after=remainingNeed(need,candidate,0);
          return {SKU:need.sku,Destination:need.site,Unit:need.unit,Through:need.horizonEnd,
            Baseline:overlap?null:before.quantity,Proposed:overlap?null:after.quantity,
            "First Short Date":overlap?null:after.date||"Covered",
            Basis:overlap?"Reconcile inbound with scheduled output before comparing.":"Assumes firm batches complete and arrive on their scheduled dates."};
        })}/>}
      </details>
      <details open><summary>Batch And Supply Effects</summary>
        <Table compact title="Allocation Of Selected Lot" rows={[...result.originalLot.allocations.map(r => ({Plan:"Baseline",...r,Unit:lot.unit})),...result.proposedLot.allocations.map(r=>({Plan:"Proposed",...r,Unit:lot.unit}))]}/>
        <Table compact title="Material Shortages In Each Plan" rows={[...result.baseline.ledger.filter(r=>r.shortage>0).map(r=>({Plan:"Baseline",Order:r.order,Site:r.site,Date:r.date,Material:r.component,Shortage:r.shortage,Unit:r.unit})),...result.candidate.ledger.filter(r=>r.shortage>0).map(r=>({Plan:"Proposed",Order:r.order,Site:r.site,Date:r.date,Material:r.component,Shortage:r.shortage,Unit:r.unit}))]}/>
      </details>
      <details><summary>Receipts, Capacity And Exclusions</summary>
        <Table compact title="Projected Receipt Allocations" rows={result.candidate.ledger.flatMap(row => row.allocations.filter(a=>a.kind==="Expected Receipt").map(a=>({Order:row.order,Material:row.component,Site:row.site,Receipt:a.supply.id,Arrival:a.supply.date,Use:row.date,Quantity:a.quantity,Unit:row.unit})))}/>
        <Table compact title="Proposed Slot Capacity" rows={result.draft.validation.capacity.map(r=>({Slot:r.slot.id,Date:r.slot.date,Site:r.slot.site,Status:r.slot.status,Firm:r.firm,Tentative:r.tentative,Remaining:r.remaining,Unit:r.slot.unit}))}/>
        {result.candidate.excluded.length>0 && <Table compact title="Excluded Proposed Orders" rows={result.candidate.excluded.map(r=>({Order:r.order,Date:r.date,Reason:r.reason}))}/>}
        <p>Future receipts depend on actual arrival and QC release. A residual is unallocated within the supplied schedule. Actual disposal and financial impact require further records.</p>
      </details>
    </>}
  </section>;
}

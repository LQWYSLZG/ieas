import { useToolSetting } from "../../platform/workspace/tool-settings";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useRequirement, type FinishedRequirement } from "../../platform/workspace/requirements";
import { analyzePlan, type ProductionPlan } from "./planning";
import { useSelectedLotDataset } from "./InventorySelection";
import {planMaterials} from "./mrp";
import { saveBatchRevision } from "./batch-edit";

type PlanDataset = { id: string; version: number; data: ProductionPlan & { sourceFiles: File[] } };
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

import { remainingNeed, scheduledSupply, shiftedDate as shiftDate } from "./finished-coverage";

export default function ProductionProposal({ id, dataset, onSave }: {
  id: string; dataset?: PlanDataset; onSave: (id: string) => void;
}) {
  const need = useRequirement(id);
  return <section className="sc-panel pp-proposal">
    <div className="pp-board-head"><h2>Finished Product Requirement</h2><Link to="/inventory-assistant/overview">Stock Shortages</Link></div>
    {!need ? <p role="alert">This requirement expired or its source changed. Select a current requirement in Inventory Management.</p> : <>
      <div className="pp-batch-details"><dl>
        <div><dt>Finished SKU</dt><dd>{need.sku}</dd></div>
        <div><dt>Destination</dt><dd>{need.site}</dd></div>
        <div><dt>Required By</dt><dd>{need.needDate}</dd></div>
        <div><dt>Net Requirement</dt><dd>{number.format(need.quantity)} {need.unit}</dd></div>
      </dl></div>
      <p>Demand source · {need.demandSource} · As of {need.asOf}</p>
      {need.kind !== "make" ? <p>This requirement follows the purchasing route.</p> :
        dataset ? <ProposalForm key={need.id + ":" + dataset.version} dataset={dataset} need={need} onSave={onSave} /> :
        <p>Import the production workbook to match this requirement to a recipe and slot.</p>}
    </>}
  </section>;
}

function ProposalForm({ need, dataset, onSave }: { need: FinishedRequirement; dataset: PlanDataset; onSave: (id: string) => void }) {
  const plan = dataset.data;
  const batches = useMemo(() => scheduledSupply(plan, need), [plan, need]);
  const firm = batches.reduce((n, row) => n + Math.round(row.line.quantity * 1000), 0) / 1000;
  const mixed = need.totalInbound > 0 && firm > 0;
  const [overlap, setOverlap] = useToolSetting(["ProductionProposal.overlap", need.id], "");
  const overlapValid = !mixed || (overlap.trim() !== "" && Number.isFinite(Number(overlap)) &&
    Number(overlap) >= 0 && Number(overlap) <= Math.min(need.totalInbound, firm));
  const remainder = remainingNeed(need, batches, mixed && overlapValid ? Number(overlap) : 0);
  const net = remainder.quantity;
  const [slotId, setSlotId] = useToolSetting(["ProductionProposal.slotId", need.id], "");
  const [revision, setRevision] = useToolSetting(["ProductionProposal.revision", need.id], "");
  const [batchId, setBatchId] = useToolSetting(["ProductionProposal.batchId", need.id], "");
  const [quantity, setQuantity] = useToolSetting<string | null>(["ProductionProposal.quantity", need.id], null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const matchingRecipes = plan.boms.filter(bom => bom.sku === need.sku && bom.outputUnit === need.unit);
  const sites = [...new Set(plan.slots.filter(slot => slot.unit === need.unit).map(slot => slot.site))].sort();
  const [producingSite, setProducingSite] = useToolSetting(["ProductionProposal.producingSite", need.id], sites.includes(need.site) ? need.site : "");
  const [transit, setTransit] = useToolSetting(["ProductionProposal.transit", need.id], "");
  const remote = !!producingSite && producingSite !== need.site;
  const days = remote ? Number(transit) : 0;
  const routeReady = !!producingSite && (!remote || /^\d+$/.test(transit) && Number.isInteger(days) && days <= 3660);
  const finishBy = routeReady ? shiftDate(remainder.date || need.needDate, -days) : "";
  const slots = plan.slots.filter(slot => slot.site === producingSite && slot.unit === need.unit && slot.status === "confirmed" &&
    slot.date > need.asOf && slot.date <= finishBy);
  const slot = slots.find(row => row.id === slotId);
  const recipes = matchingRecipes.filter(bom => slot && bom.effectiveFrom <= slot.date && (!bom.effectiveThrough || slot.date <= bom.effectiveThrough));
  const bom = recipes.find(item => item.revision === revision);
  const selectedStock = useSelectedLotDataset();
  const slotLoad = useMemo(()=>analyzePlan(plan).capacity.find(r=>r.slot.id===slotId),[plan,slotId]);
  const proposedQuantity = Number(quantity ?? net);
  const validQuantity = !!slot && proposedQuantity>=slot.minBatch && proposedQuantity>0 &&
    proposedQuantity<=slot.capacity-(slotLoad?.firm??0) && (need.unit!=="EA" || Number.isInteger(proposedQuantity));
  const materialPreview = useMemo(() => {
    if(!slot || !bom || !validQuantity || !selectedStock) return undefined;
    const id=batchId.trim();
    if(!id || plan.schedule.some(row=>row.id===id)) return "Enter a unique order ID to check material coverage.";
    const draft={...plan,schedule:[...plan.schedule,{id,site:slot.site,slot:slot.id,date:slot.date,sku:bom.sku,
      unit:bom.outputUnit,quantity:proposedQuantity,revision:bom.revision,status:"firm" as const,source:{sheet:"Draft",row:1}}]};
    try {
      const result=planMaterials(draft,selectedStock.data);
      const excluded=result.excluded.find(r=>r.order===id);
      if(excluded)return "Material assessment unavailable · "+excluded.reason;
      const gaps=result.ledger.filter(r=>r.order===id&&r.shortage>0);
      const due=result.ledger.some(r=>r.order===id&&r.fromReceipts>0);
      if(gaps.length)return "Projected material shortages · "+gaps.map(r=>r.component+" "+number.format(r.shortage)+" "+r.unit).join(", ");
      return due?"Materials depend on confirmed incoming receipts.":"Released lots cover this batch in the projected schedule.";
    } catch(e) {return e instanceof Error?e.message:"Material assessment unavailable.";}
  },[slot,bom,validQuantity,selectedStock,plan,proposedQuantity,batchId]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !slot || !bom || !overlapValid || !validQuantity || net <= 0) return;
    setBusy(true); setError("");
    try {
      const id = batchId.trim();
      await saveBatchRevision(dataset, {id, sku:need.sku, unit:need.unit, site:producingSite, destination:need.site, transitDays:days, revision:bom.revision,
        quantity:Number(quantity ?? net), status:"firm", slot:slot.id, date:slot.date}, undefined, () => mounted.current);
      onSave(id);
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Could not save the batch."); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <>
    <p>Scheduled firm production through {need.horizonEnd} · {number.format(firm)} {need.unit}</p>
    {batches.length > 0 && <details><summary>Scheduled Supply</summary>
      {batches.map(({line}) => <p key={line.id}>{line.date} · {line.id} · {number.format(line.quantity)} {line.unit}</p>)}
      <p>Only batches committed to {need.site} count. Unassigned output at other sites is excluded.</p>
      <p>Scheduled output assumes material availability and completion on the batch date.</p>
    </details>}
    {mixed && <label>Scheduled production already counted in the {number.format(need.totalInbound)} {need.unit} inbound
      <input aria-label="Overlap Quantity" type="number" min="0" max={Math.min(need.totalInbound, firm)} step=".001" value={overlap}
        onChange={e => { setOverlap(e.target.value); setQuantity(null); }} />
    </label>}
    {!overlapValid ? <p>Enter the matching quantity from your receipts, including zero if the supplies are independent.</p> :
      <p><strong>Remaining requirement · {number.format(net)} {need.unit}{net > 0 && " by " + remainder.date}</strong></p>}
    {overlapValid && net > 0 && <div className="production-scenario">
      <label>Producing Site<select value={producingSite} onChange={e => {
        setProducingSite(e.target.value); setTransit(""); setSlotId(""); setRevision("");
      }}><option value="">Select Producing Site</option>{sites.map(name => <option key={name}>{name}</option>)}</select></label>
      {remote && <label>Transit to {need.site} (days)<input type="number" min="0" max="3660" step="1" value={transit}
        onChange={e => { setTransit(e.target.value); setSlotId(""); setRevision(""); }} /></label>}
      {routeReady && <p>Latest production date · {finishBy}{remote && " · Planner-entered transit assumption"}</p>}
    </div>}
    {overlapValid && net > 0 && routeReady && (!matchingRecipes.length ? <p role="status">No recipe matches this finished SKU and output unit.</p> :
      !slots.length ? <p role="status">No confirmed production slot at {producingSite} in {need.unit} finishes by {finishBy}.</p> :
      <form className="production-scenario" onSubmit={submit}>
        <label>Order ID<input value={batchId} required onChange={e => setBatchId(e.target.value)} /></label>
        <label>Production Slot<select value={slotId} onChange={e => { setSlotId(e.target.value); setRevision(""); }} required>
          <option value="">Choose Slot</option>{slots.map(s => <option key={s.id} value={s.id}>{s.date} · {s.id}</option>)}</select></label>
        <label>Recipe Revision<select required value={revision} onChange={e => setRevision(e.target.value)}>
          <option value="">Choose Revision</option>{recipes.map(b => <option key={b.revision}>{b.revision}</option>)}</select></label>
        {slot && slotLoad && <p>Minimum batch · {number.format(slot.minBatch)} {need.unit} · Capacity after firm bookings · {number.format(slot.capacity-slotLoad.firm)} {need.unit} · Tentative bookings · {number.format(slotLoad.tentative)} {need.unit}</p>}
        {slot && !recipes.length && <p role="status">No matching recipe is effective on {slot.date}.</p>}
        <label>Batch Quantity ({need.unit})<input type="number" min=".001" max="1000000000" step=".001" required
          value={quantity ?? net} onChange={e => setQuantity(e.target.value)} /></label>
        {bom && <p role="status">{!validQuantity?"Review the quantity against the slot minimum, remaining capacity and output unit.":materialPreview ?? "Select the inventory snapshot below to check material coverage before scheduling."}</p>}
        <button disabled={!slot || !bom || !validQuantity || busy} type="submit">{busy ? "Saving…" : "Schedule Firm Batch"}</button>
      </form>)}
    {error && <p role="alert">{error}</p>}
  </>;
}

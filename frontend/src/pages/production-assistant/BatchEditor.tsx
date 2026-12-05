import { SheetDialog } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ProductionPlan } from "./planning";
import { saveBatchRevision } from "./batch-edit";

type Dataset = { id: string; version: number; data: ProductionPlan & { sourceFiles: File[] } };

export default function BatchEditor({ dataset, onSave }: { dataset: Dataset; onSave: (id: string) => void }) {
  const { data } = dataset;
  const [open, setOpen] = useToolSetting("BatchEditor.open", false);
  const [order, setOrder] = useToolSetting("BatchEditor.order", "");
  const [id, setId] = useToolSetting("BatchEditor.id", "");
  const [bomIndex, setBomIndex] = useToolSetting("BatchEditor.bomIndex", "");
  const [slotId, setSlotId] = useToolSetting("BatchEditor.slotId", "");
  const [qty, setQty] = useToolSetting("BatchEditor.qty", "");
  const [booking, setBooking] = useToolSetting<"firm" | "tentative">("BatchEditor.booking", "firm");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const bom = data.boms[Number(bomIndex)];
  const source = data.sourceFiles[0];
  function selectOrder(value: string) {
    const entry = data.schedule.find(item => item.id === value);
    setOrder(value); setId(entry?.id ?? ""); setQty(entry ? String(entry.quantity) : "");
    const index = data.boms.findIndex(row => row.sku === entry?.sku && row.revision === entry.revision);
    setBomIndex(index < 0 ? "" : String(index)); setSlotId(entry?.slot ?? "");
    setBooking(entry?.status ?? "firm"); setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const slot = data.slots.find(item => item.id === slotId);
    if (busy || !slot || bomIndex === "" || !bom) return;
    setBusy(true); setError("");
    try {
      const batch = { id: id.trim(), sku: bom.sku, revision: bom.revision, unit: bom.outputUnit,
        quantity: Number(qty), status: booking, slot: slot.id, site: slot.site, date: slot.date };
      await saveBatchRevision(dataset, batch, order || undefined, () => live.current);
      onSave(batch.id);
    } catch (cause) { if (live.current) setError(cause instanceof Error ? cause.message : "Could not save this batch."); }
    finally { if (live.current) setBusy(false); }
  }

  return <div className="batch-editor">
    <div className="production-actions">
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(!open)}>Plan a Batch</button>
      {source && <a href="#" download={source.name} onClick={event => {
        const url = URL.createObjectURL(source); event.currentTarget.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }}>Download Current Plan</a>}
    </div>
    {open && <SheetDialog title="Plan a Batch" close={()=>setOpen(false)}><form onSubmit={save} className="production-scenario">
      <label>Batch<select value={order} onChange={e => selectOrder(e.target.value)}>
        <option value="">New Batch</option>{data.schedule.map(row => <option key={row.id}>{row.id}</option>)}</select></label>
      <label>Order ID<input required value={id} onChange={e => setId(e.target.value)} /></label>
      <label>Product and Revision<select required value={bomIndex} onChange={e => { setBomIndex(e.target.value); setSlotId(""); }}>
        <option value="">Select Recipe</option>{data.boms.map((row,i) => <option key={i} value={i}>{row.sku} · {row.revision}</option>)}</select></label>
      <label>Production Slot<select required value={slotId} onChange={e => setSlotId(e.target.value)}>
        <option value="">Select Slot</option>{data.slots.filter(row => bomIndex !== "" && row.unit === bom?.outputUnit && row.status !== "unavailable").map(row =>
          <option key={row.id} value={row.id}>{row.date} · {row.site} · {row.id} · {row.status}</option>)}</select></label>
      <label>Quantity {bomIndex !== "" && bom?.outputUnit}<input type="number" step=".001" min=".001" required value={qty} onChange={e => setQty(e.target.value)} /></label>
      <label>Booking<select value={booking} onChange={e => setBooking(e.target.value as typeof booking)}>
        <option value="firm">Firm</option><option value="tentative">Tentative</option></select></label>
      <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Plan Revision"}</button>
      {error && <p role="alert" className="production-error">{error}</p>}
    </form></SheetDialog>}
  </div>;
}

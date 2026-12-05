import { DetailButton } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import { TermHelp } from "../../components/TermHelp";
import { focusedOrder } from "./order-focus";
import { InventorySelection } from "./InventorySelection";
import { useId, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import TimingReview from "./TimingReview";
import RecoveryImpact from "./RecoveryImpact";
import { workspace } from "../../platform/workspace/store";
import { lotImportId, type LotImport } from "../inventory-assistant/lots";
import { Table } from "../inventory-assistant/Table";
import {
  compareRecovery, compareRequirements, feasibilityWorkbook, lotExceptions, reportRules,
  type FeasibilityResult, type Recovery,
} from "./feasibility";
import { productionPlanId, type ProductionPlan } from "./planning";

type Plan = { data: ProductionPlan & { sourceFiles: File[] }; version: number };
type Inventory = { data: LotImport & { sourceFiles: File[] }; version: number };

export default function FeasibilityStudio({ plan }: { plan: Plan }) {
  const [params] = useSearchParams();
  const focus = focusedOrder(params);
  return <InventorySelection key={plan.version}>{stock =>
    <Studio key={JSON.stringify([plan.version, stock.version, focus])} focus={focus} plan={plan} stock={stock} />
  }</InventorySelection>;
}

function Studio({ plan, stock, focus }: { plan: Plan; stock: Inventory; focus: string }) {
  const recoveryLabel = useId();
  const [mode, setMode] = useToolSetting<Recovery["kind"]>(["FeasibilityStudio.mode", stock.version, focus], "baseline");
  const [target, setTarget] = useToolSetting(["FeasibilityStudio.target", stock.version, focus], "");
  const [value, setValue] = useToolSetting(["FeasibilityStudio.value", stock.version, focus], "");
  const [amount, setAmount] = useToolSetting(["FeasibilityStudio.amount", stock.version, focus], "");
  const [currency, setCurrency] = useToolSetting(["FeasibilityStudio.currency", stock.version, focus], "USD");
  const [result, setResult] = useState<FeasibilityResult>();
  const [error, setError] = useState("");
  const focusedOrder = plan.data.schedule.find(row => row.id === focus);
  const focusedBom = focusedOrder && plan.data.boms.find(row => row.sku === focusedOrder.sku && row.revision === focusedOrder.revision);
  const receipts = stock.data.receipts.filter(receipt => receipt.status === "confirmed" && receipt.expected > stock.data.snapshotDate &&
    (!focusedOrder || (receipt.location === focusedOrder.site &&
      focusedBom?.components.some(component => component.id === receipt.sku && component.unit === receipt.unit))));
  const orders = plan.data.schedule.filter(order => order.status === "firm");
  const order = orders.find(row => row.id === target);
  const slots = order ? plan.data.slots.filter(slot => slot.id !== order.slot && slot.status === "confirmed" &&
    slot.site === order.site && slot.unit === order.unit && slot.date >= stock.data.snapshotDate) : [];
  const sources = {
    production: plan.data.sourceFiles[0].name, productionVersion: plan.version,
    inventory: stock.data.sourceFiles[0].name, inventoryVersion: stock.version,
  };

  function run(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      setResult(compareRecovery(plan.data, stock.data, mode === "expedite" ? { kind: mode, receiptId: target, date: value }
        : mode === "reschedule" ? { kind: mode, orderId: target, slotId: value } : { kind: mode }));
    } catch (error) {
      setResult(undefined);
      setError(error instanceof Error ? error.message : "The scenario could not be evaluated.");
    }
  }

  function download(event: MouseEvent<HTMLAnchorElement>) {
    if (!result || !workspace.select("production", planRef) || !workspace.select("inventory-lots", inventoryRef)) {
      event.preventDefault();
      setResult(undefined);
      setError("The source workbooks changed. Run the analysis again.");
      return;
    }
    const cost = result.recovery.kind !== "baseline" && amount !== "" ? { amount: Number(amount), currency } : null;
    if (cost && (!Number.isFinite(cost.amount) || cost.amount < 0 || !/^\d+(\.\d{1,2})?$/.test(amount))) {
      event.preventDefault();
      setError("Enter a nonnegative recovery cost with up to two decimals, or leave it blank.");
      return;
    }
    try {
      const url = URL.createObjectURL(new Blob([feasibilityWorkbook(result, sources, cost)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      event.currentTarget.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setError("");
    } catch {
      event.preventDefault();
      setError("The feasibility report could not be exported.");
    }
  }

  function selectMode(next: Recovery["kind"]) {
    setMode(next);
    setTarget(next === "reschedule" && focusedOrder?.status === "firm" ? focusedOrder.id : "");
    setValue("");
    setResult(undefined);
    setError("");
    setAmount("");
  }

  const planRef = { id: productionPlanId, version: plan.version };
  const inventoryRef = { id: lotImportId, version: stock.version };
  const comparison = result && compareRequirements(result);
  const exceptions = result && lotExceptions(result);
  return <div className="pp-desk">
    <aside className="sc-panel pp-rail">
      <h2>{focusedOrder ? "Recovery For " + focusedOrder.id : "Recovery Comparison"}</h2>
      {focus && <p>{focusedOrder ? focusedOrder.sku + " · " + focusedOrder.site + " · " + focusedOrder.date :
        "The selected order is unavailable in this production plan."} · <Link to="?view=feasibility">All Orders</Link></p>}
      <DetailButton title="Source Versions">
      <p>Production · {sources.production} · Version {sources.productionVersion}</p>
      <p>Inventory · {sources.inventory} · Version {sources.inventoryVersion} · Snapshot {stock.data.snapshotDate}</p>
      </DetailButton>
      <form className="production-scenario" onSubmit={run}>
        <div className="sc-field"><span id={recoveryLabel}><TermHelp term="Recovery Option"/></span>
          <select aria-labelledby={recoveryLabel} value={mode} onChange={event => {
            selectMode(event.target.value as Recovery["kind"]);
          }}>
            <option value="baseline">Baseline</option>
            <option value="expedite">Expedite Confirmed Receipt</option>
            <option value="reschedule">Move Firm Order To Another Slot</option>
          </select>
        </div>
        {mode !== "baseline" && <label>{mode === "expedite" ? "Confirmed Receipt" : "Firm Order"}
          <select required value={target} onChange={event => { setTarget(event.target.value); setValue(""); setResult(undefined); }}>
            <option value="">Select</option>
            {mode === "expedite" ? receipts.map(row => <option key={row.id} value={row.id}>{row.id} · {row.sku} · {row.expected}</option>)
              : orders.filter(row => !focusedOrder || row.id === focusedOrder.id).map(row => <option key={row.id} value={row.id}>{row.id} · {row.sku} · {row.date}</option>)}
          </select>
        </label>}
        {mode === "expedite" && <label>Proposed Arrival
          <input type="date" required min={stock.data.snapshotDate} value={value}
            onInput={event => { setValue(event.currentTarget.value); setResult(undefined); }} />
        </label>}
        {mode === "reschedule" && <label>New Confirmed Slot
          <select required value={value} onChange={event => { setValue(event.target.value); setResult(undefined); }}>
            <option value="">Select</option>
            {slots.map(slot => <option key={slot.id} value={slot.id}>{slot.id} · {slot.date}</option>)}
          </select>
        </label>}
        <div className="production-actions"><button className="production-primary" type="submit" disabled={mode !== "baseline" && (!target || !value)}>
          Run Feasibility
        </button></div>
      </form>
      {mode === "expedite" && !receipts.length && <p>No confirmed future receipts can be expedited.</p>}
      {mode === "reschedule" && target && !slots.length && <p>No other confirmed slot matches this order's site and unit.</p>}
      {error && <p className="production-error" role="alert">{error}</p>}
      <DetailButton title="Ingredient Timing &amp; Batch Mix"><TimingReview plan={plan.data} stock={stock.data} /></DetailButton>
    </aside>
    <div className="pp-results">
    {!result && <section className="sc-panel"><Table compact title="Scheduled Orders" rows={plan.data.schedule.filter(row=>!focus || row.id===focus).map(row=>({
      Order:row.id,Product:row.sku,Site:row.site,Date:row.date,Quantity:row.quantity,Unit:row.unit,Booking:row.status,
    }))}/></section>}
    {result && <>
      <RecoveryImpact result={result} focus={focus} source={sources.inventory} />
      <section className="sc-panel">
        <h2>Feasibility Report</h2>
        <p>{result.assumption}</p>
        <div className="production-scenario">
          {mode !== "baseline" && <>
            <label>Estimated Recovery Cost (Optional)
              <input type="number" min="0" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} />
            </label>
            <label>Currency
              <select value={currency} onChange={event => setCurrency(event.target.value)}>
                {["USD", "CAD", "EUR", "GBP", "JPY", "CNY", "MXN", "AUD"].map(code => <option key={code}>{code}</option>)}
              </select>
            </label>
          </>}
          <div className="production-actions"><a href="#" download="FORGEYI-Feasibility.xlsx" onClick={download}>Export Feasibility Report</a></div>
        </div>
        <DetailButton title="Planning Rules &amp; Approvals"><ul>{reportRules.map(rule => <li key={rule}>{rule}</li>)}</ul></DetailButton>
      </section>
      <DetailButton title="Order, Material And Lot Evidence">
      <Table compact title="Order Feasibility" rows={result.scenario.orders.map((row, i) => ({
        ...row, "Baseline Decision": result.baseline.orders[i].Decision,
      }))} />
      {!!comparison?.length && <Table compact title="Material Comparison" rows={comparison} />}
      {!!exceptions?.length && <Table compact title="Lot Exceptions" rows={exceptions} />}
      </DetailButton>
    </>}
    </div></div>;
}

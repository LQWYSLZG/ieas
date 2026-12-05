import { Table } from "../inventory-assistant/Table";
import { orderLink } from "./order-focus";
import { Link } from "react-router-dom";
import { type FeasibilityResult } from "./feasibility";
import { ShortageList } from "./MaterialCoverage";

const decisions = [
  ["Covered By Released Lots", "Released lots", "released"],
  ["Receipt Dependent", "Receipt dependent", "receipt"],
  ["Material Shortage", "Material shortage", "gap"],
  ["Excluded", "Excluded", "excluded"],
] as const;

function PlanProfile({ title, phase }: { title: string; phase: FeasibilityResult["baseline"] }) {
  const counts = decisions.map(([decision, label, color]) => ({
    label, color, count: phase.orders.filter(order => order.Decision === decision).length,
  }));
  return <article className="pp-profile">
    <h3>{title}</h3>
    <div className="pp-coverage-track" aria-hidden="true">{counts.map(({ label, color, count }) =>
      count > 0 && <span key={label} className={"pp-" + color} style={{ width: (100 * count / phase.orders.length) + "%" }} />)}</div>
    <div className="pp-coverage-key">{counts.map(({ label, color, count }) =>
      <span key={label}><i className={"pp-" + color} />{label} <b>{count}</b></span>)}</div>
  </article>;
}

export default function RecoveryImpact({ result, focus, source }: { result: FeasibilityResult; focus: string; source: string }) {
  const scenario = result.recovery.kind !== "baseline";
  const baselineOrder = result.baseline.orders.find(row => row["Order ID"] === focus);
  const scenarioOrder = result.scenario.orders.find(row => row["Order ID"] === focus);
  const remaining = result.scenario.net.ledger.filter(row => row.shortage > 0);
  const baseByKey = new Map(result.baseline.net.ledger.map(row => [JSON.stringify([row.order, row.component]), row]));
  const recovered = result.scenario.net.ledger.filter(row => {
    const before = baseByKey.get(JSON.stringify([row.order, row.component]));
    return before && before.shortage > row.shortage;
  });
  const worsened = result.scenario.net.ledger.filter(row =>
    row.shortage > (baseByKey.get(JSON.stringify([row.order, row.component]))?.shortage ?? 0));
  const oldCapacity = new Map(result.baseline.capacity.map(row => [row.slot.id, row.remaining]));
  const changedSlots = result.scenario.capacity.filter(row => oldCapacity.get(row.slot.id) !== row.remaining);
  return <section className="sc-panel">
    <h2>Order Coverage</h2>
    <div className="pp-impact"><PlanProfile title="Baseline Orders" phase={result.baseline} />
      {scenario && <PlanProfile title="Scenario Orders" phase={result.scenario} />}</div>
    {baselineOrder && scenarioOrder && <section className="pp-focus-outcome" aria-label="Selected order outcome">
      <h3>{focus} · {baselineOrder["Finished SKU"]}</h3>
      <p><strong>Baseline</strong> · {baselineOrder.Decision} · {baselineOrder["Production Date"]}</p>
      {scenario && <p><strong>Scenario</strong> · {scenarioOrder.Decision} · {scenarioOrder["Production Date"]}</p>}
      {scenarioOrder.Findings && <p>{scenarioOrder.Findings}</p>}
      <Link to={orderLink("mrp", focus)}>Inspect Baseline Materials</Link>
    </section>}
    {recovered.length > 0 && <section className="pp-recovery-delta">
      <h3>Reduced Shortages</h3>
      {recovered.slice(0, 6).map(row => {
        const key = JSON.stringify([row.order, row.component]);
        return <p key={key}><strong>{row.component} · {row.order}</strong><br />
          {baseByKey.get(key)!.shortage} {row.unit} short in baseline · {row.shortage} {row.unit} short in scenario</p>;
      })}
      {recovered.length > 6 && <p>{recovered.length} reduced shortage lines. See Material Comparison for all changes.</p>}
    </section>}
    {scenario && worsened.length > 0 && <section className="pp-recovery-delta">
      <h3>New or Increased Shortages</h3>
      <Table compact title="Affected Orders" rows={worsened.map(row => ({
        Order: row.order, Component: row.component, Site: row.site, "Need Date": row.date,
        "Baseline Shortage": baseByKey.get(JSON.stringify([row.order,row.component]))?.shortage ?? 0,
        "Scenario Shortage": row.shortage, Unit: row.unit,
      }))} />
    </section>}
    {changedSlots.length > 0 && <section className="pp-recovery-delta"><h3>Capacity Changes</h3>
      {changedSlots.map(({ slot, remaining }) => <p key={slot.id}><strong>{slot.site} · {slot.date} · {slot.id}</strong><br />
        Remaining capacity · {oldCapacity.get(slot.id)} {slot.unit} in baseline · {remaining} {slot.unit} in scenario</p>)}
    </section>}

    {remaining.length > 0 ? <ShortageList title={scenario ? "Remaining Material Shortages" : "Baseline Material Shortages"} lines={remaining} source={source} /> :
      <p>{result.scenario.net.ledger.length ? "All assessed orders have projected material coverage." : "No firm orders qualified for material assessment."}</p>}
  </section>;
}

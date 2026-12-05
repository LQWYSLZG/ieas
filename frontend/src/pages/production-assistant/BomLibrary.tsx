import { DetailButton } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import { TermHelp } from "../../components/TermHelp";
import { useSearchParams } from "react-router-dom";
import { focusedOrder } from "./order-focus";
import { useId } from "react";
import { Table } from "../inventory-assistant/Table";
import type { ProductionPlan } from "./planning";
import "./materials-views.css";

export default function BomLibrary({ plan }: { plan: ProductionPlan }) {
  const revisionId = useId();
  const [params] = useSearchParams();
  const orderId = focusedOrder(params);
  const order = plan.schedule.find(row => row.id === orderId);
  const [product, setProduct] = useToolSetting(["BomLibrary.product", orderId], order?.sku ?? "");
  const [revision, setRevision] = useToolSetting(["BomLibrary.revision", orderId], order?.revision ?? "");
  const [compare, setCompare] = useToolSetting(["BomLibrary.compare", orderId], "");
  const [search, setSearch] = useToolSetting(["BomLibrary.search", orderId], "");
  const [page, setPage] = useToolSetting(["BomLibrary.page", orderId], 0);
  const products = [...new Set(plan.boms.map(bom => bom.sku))].sort();
  const sku = products.includes(product) ? product : products[0];
  const revisions = plan.boms.filter(bom => bom.sku === sku).sort((a, b) =>
    b.effectiveFrom.localeCompare(a.effectiveFrom) || a.revision.localeCompare(b.revision));
  const bom = revisions.find(row => row.revision === revision) ?? revisions[0];
  if (!bom) return <section className="sc-panel">No BOM revisions in this workbook.</section>;
  const prior = revisions.find(b => b.revision === compare && b.revision !== bom.revision);
  const currentComponents = new Map(bom.components.map(c=>[c.id,c]));
  const priorComponents = new Map(prior?.components.map(c=>[c.id,c]));
  const changes = [...new Set([...currentComponents.keys(), ...priorComponents.keys()])].flatMap(id => {
    const a = priorComponents.get(id), b = currentComponents.get(id);
    if (a && b && a.quantity===b.quantity && a.unit===b.unit && a.scrapPercent===b.scrapPercent) return [];
    return [{ Component:id, Change:!a?"Added":!b?"Removed":"Changed",
      "Comparison Quantity":a ? a.quantity+" "+a.unit : "—", "Selected Quantity":b ? b.quantity+" "+b.unit : "—",
      "Comparison Scrap (%)":a?.scrapPercent ?? null, "Selected Scrap (%)":b?.scrapPercent ?? null }];
  });
  const matching = bom.components.filter(row => row.id.toLowerCase().includes(search.toLowerCase()));
  const lastPage = Math.max(0, Math.ceil(matching.length / 12) - 1);
  const shownPage = Math.min(page, lastPage);
  const rows = plan.boms.flatMap(b => b.components.map(c => ({
    "Finished SKU": b.sku, Revision: b.revision, "Effective From": b.effectiveFrom, "Effective Through": b.effectiveThrough,
    "Batch Output": b.batchOutput, "Output Unit": b.outputUnit, "Yield %": b.yieldPercent, Component: c.id,
    Quantity: c.quantity, Unit: c.unit, "Scrap Allowance %": c.scrapPercent, Source: c.source.sheet + " · Row " + c.source.row,
  })));
  return <div className="pp-material-view pp-desk">
    <aside className="sc-panel pp-rail"><h2>Recipe Selection</h2>
      <div className="pp-material-toolbar">
        <label>Finished SKU<select value={sku} onChange={event => {
          setProduct(event.target.value); setRevision(""); setCompare(""); setSearch(""); setPage(0);
        }}>{products.map(id => <option key={id}>{id}</option>)}</select></label>
        <div className="sc-field"><span id={revisionId}><TermHelp term="Revision">BOM Revision</TermHelp></span><select aria-labelledby={revisionId} value={bom.revision} onChange={event => {
          setRevision(event.target.value); setPage(0);
        }}>{revisions.map(b => <option key={b.revision}>{b.revision}</option>)}</select></div>
      </div>
    {revisions.length > 1 && <DetailButton title="Compare BOM Revisions">
      <label>Compare {bom.revision} With<select value={prior?.revision ?? ""} onChange={e=>setCompare(e.target.value)}>
        <option value="">Select Revision</option>{revisions.filter(b=>b.revision!==bom.revision).map(b=><option key={b.revision}>{b.revision}</option>)}
      </select></label>
      {prior && <><p>{prior.revision}: {prior.batchOutput} {prior.outputUnit} per batch at {prior.yieldPercent}% yield ·
        {" "}{bom.revision}: {bom.batchOutput} {bom.outputUnit} per batch at {bom.yieldPercent}% yield</p>
        {changes.length ? <Table compact title="Component Changes per Batch" rows={changes}/> : <p>Direct component quantities, units and scrap allowances match.</p>}</>}
    </DetailButton>}
    <DetailButton title="BOM Source Records"><Table title="BOM Components" rows={rows} /></DetailButton>
    </aside>
    <section className="sc-panel"><div className="pp-recipe-root">
        <div><h2>{sku}</h2><span>Revision {bom.revision} · Effective {bom.effectiveFrom}{bom.effectiveThrough && " through " + bom.effectiveThrough}</span></div>
        <dl><div><dt>Batch Output</dt><dd>{bom.batchOutput.toLocaleString()} {bom.outputUnit}</dd></div>
          <div><dt><TermHelp term="Yield"/></dt><dd>{bom.yieldPercent}%</dd></div></dl>
      </div>
      <div className="pp-component-head"><h3>Direct Components ({bom.components.length})</h3>
        <label>Find Component<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
      </div>
      <ul className="pp-recipe-branches">{matching.slice(shownPage * 12, (shownPage + 1) * 12).map(component =>
        <li key={component.id}><strong>{component.id}</strong><span>{component.quantity.toLocaleString()} {component.unit}</span>
          {component.scrapPercent > 0 && <small>Scrap allowance {component.scrapPercent}%</small>}</li>)}</ul>
      {!matching.length && <p>No matching components.</p>}
      {lastPage > 0 && <div className="sc-pager"><button disabled={!shownPage} onClick={() => setPage(shownPage - 1)}>Previous</button>
        <span>Page {shownPage + 1} of {lastPage + 1}</span><button disabled={shownPage === lastPage} onClick={() => setPage(shownPage + 1)}>Next</button></div>}
    </section>
  </div>;
}

import { useToolSetting } from "../../platform/workspace/tool-settings";
import { TrendChart } from "./TrendChart";
import { TermHelp } from "../../components/TermHelp";
import {useEffect, useMemo, useRef, useState} from "react";
import {Link, useNavigate} from "react-router-dom";
import {adjustForecastReview, type ForecastReviewInput, inventorySourceToken, openRequirement, type FinishedRequirement} from "../../platform/workspace/requirements";
import {reconcileStock} from "../../platform/workspace/integrity";
import {useWorkspaceDatasets} from "../../platform/workspace/store";
import {getSharedData} from "./shared-data";
import type {Data} from "./workbook";
import {projectedBalances,remainingNeed,scheduledSupply} from "../production-assistant/finished-coverage";
import {finishedNeeds, type Finding} from "./finished-needs";
import "./overview.css";

const reviewSettings = new WeakMap<Data,{days:number; asOf:string}>();
const fmt = (n:number) => n.toLocaleString(undefined,{maximumFractionDigits:3});
function Purchase({row,unit,need}:{row:Finding;unit:string;need:FinishedRequirement}) {
  const plan=useWorkspaceDatasets().find(d=>d.kind==="production");
  const batches=useMemo(()=>plan?.kind==="production"?scheduledSupply(plan.data,need):[],[plan,need]);
  const firm=batches.reduce((sum,b)=>sum+b.line.quantity,0);
  const [overlap,setOverlap]=useToolSetting(["Overview.overlap", need.id, plan?.version], "");
  const maxOverlap=Math.min(firm,need.totalInbound);
  const valid=!maxOverlap || overlap.trim()!=="" && Number.isFinite(+overlap) && +overlap>=0 && +overlap<=maxOverlap;
  const remaining=remainingNeed(need,batches,valid?Number(overlap):0);
  const [index,setIndex] = useToolSetting(["Overview.index", need.id, plan?.version], row.quotes.length===1?"0":"");
  const q = index === "" ? undefined : row.quotes[Number(index)];
  const pack = q?.pack || 1;
  const qty = Math.ceil(Math.max(remaining.quantity,q?.moq || 0)/pack)*pack;
  const orderTime = q?.lead == null ? NaN : Date.parse(remaining.date)-Math.ceil(q.lead)*86400000;
  const deadline = Number.isFinite(new Date(orderTime).getTime()) ? new Date(orderTime).toISOString().slice(0,10) : "";
  return <section className="fg-purchase" aria-label="Draft purchase review"><h3>Draft Purchase Review</h3>
    {firm>0&&<p>Scheduled production · {fmt(firm)} {unit} through {need.horizonEnd}. Coverage assumes batch completion.</p>}
    {maxOverlap>0&&<label>Production Already Included In Inbound<input type="number" value={overlap} min="0" max={maxOverlap} step=".001" onChange={e=>setOverlap(e.target.value)}/></label>}
    {!valid?<p>Confirm the overlap quantity (0 to {fmt(maxOverlap)} {unit}).</p>:remaining.quantity===0?<p>Scheduled supply covers this requirement.</p>:<>
    <label>Supplier Quote<select value={index} onChange={e=>setIndex(e.target.value)}>
      <option value="">Choose a quote</option>{row.quotes.map((s,i)=><option key={i} value={i}>{s.supplier || "Unnamed supplier"} · {s.cost ?? "—"} {s.currency} · row {s.source?.row ?? i+1}</option>)}</select></label>
    {q && <><dl><div><dt>Pack-Rounded Quantity</dt><dd>{fmt(qty)} {unit}</dd></div><div><dt><TermHelp term="Order By"/></dt><dd>{deadline || "Lead time needed"}</dd></div>
      <div><dt>Quoted Goods Cost</dt><dd>{q.cost != null && q.currency ? fmt(qty*q.cost)+" "+q.currency : "Cost or currency needed"}</dd></div></dl>
      <p>Shortage {fmt(remaining.quantity)} {unit} · Minimum order {fmt(q.moq ?? 0)} · Order multiple {fmt(pack)} · Proposed purchase {fmt(qty)} {unit}</p>
      <p>{q.moq==null?"No stated minimum":`Minimum ${fmt(q.moq)}`} · {q.pack==null?"Assumed order multiple of 1":`Pack size ${pack}`} · {q.capacity == null ? "Delivery capacity unverified" : qty > q.capacity ? "Exceeds quoted delivery capacity" : "Within quoted delivery capacity"}</p>
      {deadline && deadline < row.asOf && <p role="status">Order deadline precedes the stock snapshot. Review an earlier receipt or a later delivery.</p>}</>}</>}
    <Link to={"/inventory-assistant/replenishment?requirement="+encodeURIComponent(need.id)}>Review Item in Replenishment</Link>
  </section>;
}
function requirementFields(row:Finding,unit:string) {
  const {sku,site,asOf,needDate,horizonEnd,quantity,inbound,totalInbound,demandSource,stock,backlog,gross,periodDays,dailyDemand}=row;
  return {sku,site,unit,asOf,needDate,horizonEnd,quantity,inbound,totalInbound,demandSource,stock,backlog,gross,periodDays,dailyDemand,dueDays:row.quotes[0].dueDays??null};
}
function BalanceDetail({ row, batches, firstShort }: { row: Finding; batches: ReturnType<typeof scheduledSupply>; firstShort: string }) {
  const days = Array.from(projectedBalances({...requirementFields(row,row.unit), kind:"make", id:""}, batches, 0));
  const events = days.flatMap((day,index) => [
    ...(day.date === firstShort ? [{index,label:"First shortage"}] : []),
    ...(day.receipt > 0 ? [{index,label:"Inbound receipt"}] : []),
    ...(day.production > 0 ? [{index,label:"Scheduled production"}] : [])
  ]);
  return <TrendChart itemKey={JSON.stringify([row.site,row.sku])} title="Projected Available Balance" period="Date" unit={row.unit || "Units (unconfirmed)"}
    labels={days.map(d=>d.date)} series={[{name:"Projected balance",values:days.map(d=>d.closing)}]} events={events}
    detail={index => {
      const day = days[index];
      return <div className="sc-scroll"><table aria-label={"Inventory balance on "+day.date}>
        <thead><tr>{["Opening stock","Backorders","Estimated demand","Inbound receipts","Production receipts","Closing balance"].map(k=><th scope="col" key={k}><TermHelp term={k}/></th>)}</tr></thead>
        <tbody><tr>{[day.opening,day.backlog,day.demand,day.receipt,day.production,day.closing].map((v,i)=><td key={i}>{fmt(v)}</td>)}</tr></tbody>
      </table></div>;
    }} />;
}
function Decision({row,net,date,supplyNote,batches}:{batches:ReturnType<typeof scheduledSupply>;row:Finding;net:number;date:string;supplyNote:string}) {
  const navigate=useNavigate();
  const [buying,setBuying]=useState(false);
  const [purchase,setPurchase]=useToolSetting<FinishedRequirement | undefined>(
    ["purchase-review", row.sku, row.site, row.asOf, row.horizonEnd, row.quantity, row.demandSource], undefined);
  const [unit,setUnit]=useToolSetting(["Overview.unit", row.sku, row.site, row.asOf], row.unit);
  const [confirmed,setConfirmed]=useToolSetting(["Overview.confirmed", row.sku, row.site, row.asOf], false);
  const ready=!!unit.trim() && (!row.missingUnit||confirmed);
  function proceed(kind:"buy"|"make") {
    if (!ready) return;
    const req=openRequirement({...requirementFields(row,unit.trim()),kind});
    if(kind==="make") navigate("/production-assistant?view=mps&requirement="+encodeURIComponent(req.id));
    else {setPurchase(req);setBuying(true);}
  }
  return <div className="fg-detail">
    {buying && purchase && ready ? <>
      <button className="fg-return" onClick={()=>setBuying(false)}>Back to Projected Balance</button>
      <Purchase row={row} unit={unit} need={purchase} />
    </> : <>
    <dl className="fg-metrics">
      <div><dt>First Shortage</dt><dd>{date}</dd></div>
      <div><dt>Peak Shortfall</dt><dd>{fmt(net)} {unit || "units"}</dd></div>
      <div><dt>Review Through</dt><dd>{row.horizonEnd}</dd></div>
    </dl>
    <BalanceDetail row={row} batches={batches} firstShort={date} />
    {row.demandSource.includes("historical average")
      ? <p className="fg-assumption fg-history-note" tabIndex={0}>{row.demandSource.replace(/^\d+-day historical average · /,"Sales history: ")}. Projected demand is spread evenly across days. Days without sales records count as zero.</p>
      : <p className="fg-assumption">{row.demandSource}.</p>}
    {supplyNote && <p className="fg-assumption">{supplyNote}</p>}
    {row.missingUnit&&<div className="fg-confirm">{!row.unit&&<label>Planning Unit<input value={unit} maxLength={20} onChange={e=>{setUnit(e.target.value.toUpperCase());setConfirmed(false);}} /></label>}
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirm the demand and balance use the same unit.</label></div>}
    <div className="fg-actions"><button disabled={!ready} onClick={()=>proceed("buy")}>Review Purchase</button><button disabled={!ready} onClick={()=>proceed("make")}>Plan Production</button></div>
    </>}</div>;
}
type OverviewProps = {data:Data;forecast?:ForecastReviewInput};
export function Overview({data,forecast}:OverviewProps) {
  const source=inventorySourceToken(getSharedData().data);
  return <OverviewBody key={JSON.stringify([source,forecast?.id])} data={data} forecast={forecast}/>;
}
type View = "short" | "covered" | "checks";
const viewLabels: Record<View,string> = {short:"Projected Shortages",covered:"Covered Item-Locations",checks:"Data Checks"};
const rowKey = (r:{sku:string;site:string}) => JSON.stringify([r.sku,r.site]);
const perPage=12;

function OverviewBody({data,forecast}:OverviewProps) {
  const sourceData=getSharedData().data;

  const saved=reviewSettings.get(sourceData);
  const [days,setDays]=useState(saved?.days??28),[asOf,setAsOf]=useState(saved?.asOf??"");
  const [preferred,setView]=useToolSetting<View | undefined>("shortage-view",undefined);
  const [query,setQuery]=useToolSetting("shortage-search","");
  const [page,setPage]=useToolSetting("shortage-page",0);
  const [selected,setSelected]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement | null>(null);
  const all=useWorkspaceDatasets();
  const overlaps=useMemo(()=>all.flatMap(d=>d.kind==="inventory-lots"?reconcileStock(d.data,data):[]),[data,all]);
  const result=useMemo(()=>finishedNeeds(data,days,forecast,asOf,overlaps),[data,days,forecast,asOf,overlaps]);
  const plan=all.find(entry=>entry.kind==="production");
  const projected=useMemo(()=>result.findings.map(row=>{
    const need={...requirementFields(row,row.unit),kind:"make" as const,id:""};
    const batches=plan?.kind==="production" && !row.missingUnit ? scheduledSupply(plan.data,need) : [];
    const ambiguous=batches.length>0&&row.totalInbound>0;
    const net=ambiguous?{quantity:row.quantity,date:row.needDate}:remainingNeed(need,batches,0);
    const supplyNote=ambiguous?"Review potential overlap between scheduled production and inbound.":batches.length?"Includes scheduled finished supply, assuming batch completion.":"";
    return {row,net,date:net.date,supplyNote,batches:ambiguous ? [] : batches};
  }),[result,plan]);
  const shortages=projected.filter(r=>r.net.quantity>0).sort((a,b)=>a.date.localeCompare(b.date)||a.row.sku.localeCompare(b.row.sku)||a.row.site.localeCompare(b.row.site));
  const covered=[
    ...result.coveredItems.map(r=>({...r,basis:"Stock and inbound receipts"})),
    ...projected.filter(r=>r.net.quantity===0).map(({row})=>({...row,basis:"Includes scheduled production"})),
  ].sort((a,b)=>a.sku.localeCompare(b.sku)||a.site.localeCompare(b.site));
  const checks=[...result.issues,...overlaps.map(f=>({sku:f.Item,site:f.Location,reason:f.Issue}))];
  const counts={short:shortages.length,covered:covered.length,checks:checks.length};
  const outcome=counts.short?"short":counts.checks?"checks":"covered";
  const view=forecast ? outcome : preferred ?? outcome;
  const term=(forecast?"":query).trim().toLowerCase();
  const matches=(r:{sku:string;site:string})=>!term || [r.sku,r.site].some(s=>s.toLowerCase().includes(term));
  const rows=view==="short"?shortages.filter(r=>matches(r.row)):view==="covered"?covered.filter(matches):checks.filter(matches);
  const pages=Math.max(1,Math.ceil(rows.length/perPage));
  const current=Math.min(page,pages-1);
  const first=current*perPage;
  const shown=rows.slice(first,first+perPage);
  const active=shortages.find(r=>rowKey(r.row)===selected);
  useEffect(()=>{
    const el=dialog.current;
    if(active && el && !el.open) {
      if(el.showModal) el.showModal(); else el.setAttribute("open","");
    }
  },[active]);
  function dismiss() {
    dialog.current?.close?.();
    setSelected("");
    trigger.current?.focus();
  }
  return <section className="fg-queue" aria-label="Stock shortage worksheet">
    {!forecast && <div className="fg-summary" role="group" aria-label="Review by status">
      {(["short","covered","checks"] as const).map(key=><button key={key} type="button" className={'fg-status fg-'+key} aria-pressed={view===key}
        onClick={()=>{setView(key);setPage(0);}}>
        <span>{viewLabels[key]}</span><strong>{fmt(counts[key])}</strong>
      </button>)}
    </div>}
    <section className="fg-sheet">
      <div className="fg-sheet-head"><h2>{view==="short"?"Shortage Review":view==="checks"?"Data Checks":"Inventory Coverage"}</h2>
        <div className="fg-controls">{!forecast&&<label>Planning Horizon<select value={days} onChange={e=>{const n=Number(e.target.value);setDays(n);reviewSettings.set(sourceData,{days:n,asOf});setPage(0);}}>
          {[7,14,28,56,90].map(n=><option key={n} value={n}>{n} days</option>)}</select></label>}
          {data.stock.some(s=>!s.snapshotDate)&&<label>Undated Balances As Of<input type="date" value={asOf} onChange={e=>{setAsOf(e.target.value);reviewSettings.set(sourceData,{days,asOf:e.target.value});}}/></label>}
          {!forecast&&<label>Find Item or Location<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>}</div>
      </div>
      {forecast&&<div className="fg-forecast"><strong>Monthly Forecast</strong><span>{forecast.sku} · {forecast.site} · {forecast.month}</span>
        <label>Full-Month Forecast Units<input type="number" min="0" step="any" value={forecast.quantity} onChange={e=>adjustForecastReview(forecast.id,e.target.valueAsNumber)}/></label>
        <Link to="/inventory-assistant/overview">View All Items</Link>
        {result.forecastWindow&&<p className="fg-applied-demand">Projected demand · <strong>{fmt(result.forecastWindow.quantity)} {result.forecastWindow.unit}</strong> · {result.forecastWindow.from} to {result.forecastWindow.through}</p>}
      </div>}
      <div className="fg-table-scroll" tabIndex={0} role="region" aria-label={viewLabels[view]}>
        <table><thead><tr><th scope="col">Item</th><th scope="col">Location</th>
        {view==="short"?<><th scope="col">First Shortage</th><th scope="col"><TermHelp term="Peak Shortfall"/></th><th scope="col"><span className="fg-sr">Action</span></th></>
          :view==="covered"?<><th scope="col">Covered Through</th><th scope="col">Supply Included</th></>:<th scope="col">Issue</th>}</tr></thead>
        <tbody>{shown.map((r,i)=>{
          if("row" in r) return <tr key={rowKey(r.row)}><th scope="row">{r.row.sku}</th><td>{r.row.site}</td><td>{r.date}</td>
            <td className="fg-deficit">{fmt(r.net.quantity)} <small>{r.row.unit||"units"}</small></td><td><button aria-label={'Review '+r.row.sku+' at '+r.row.site} aria-haspopup="dialog" onClick={e=>{trigger.current=e.currentTarget;setSelected(rowKey(r.row));}}>Review</button></td></tr>;
          return <tr key={rowKey(r)+i}><th scope="row">{r.sku || "Unknown item"}</th><td>{r.site || "Unknown location"}</td>
          {"basis" in r?<><td>{r.horizonEnd}</td><td>{r.basis}</td></>:<td>{r.reason}</td>}</tr>;
        })}</tbody></table>
      </div>
      {!rows.length&&<p className="fg-empty" role="status">{term?"No matching items or locations.":view==="short"?(counts.checks?"No projected shortages among assessed items. Review Data Checks for unresolved items.":"No projected shortages in this horizon."):view==="checks"?"No data checks to resolve.":"No item-locations have confirmed coverage in this horizon."}</p>}
      <footer>{view==="checks"&&<Link to="/inventory-assistant/data">Open Data Management</Link>}
        {!!rows.length&&<span>{first+1}–{Math.min(first+perPage,rows.length)} of {rows.length}</span>}
        {pages>1&&<div><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><button disabled={current===pages-1} onClick={()=>setPage(current+1)}>Next</button></div>}</footer>
    </section>
    {active&&<dialog ref={dialog} className="fg-dialog" aria-labelledby="fg-dialog-title" onCancel={e=>{e.preventDefault();dismiss();}} onClick={e=>{if(e.target===dialog.current)dismiss();}}>
      <div><div className="fg-dialog-head"><div><h2 id="fg-dialog-title">{active.row.sku}</h2><span>{active.row.site}</span></div><button onClick={dismiss}>Close</button></div>
      <Decision key={selected} row={active.row} batches={active.batches} net={active.net.quantity} date={active.date} supplyNote={active.supplyNote}/></div>
    </dialog>}
  </section>;
}

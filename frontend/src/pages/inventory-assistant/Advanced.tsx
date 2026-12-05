import { useToolSetting } from "../../platform/workspace/tool-settings";
import { TermHelp } from "../../components/TermHelp";
import {useId, useMemo, useState, type CSSProperties, type ReactNode} from 'react';
import {asset} from '../../lib/asset';
import {useEngine} from './useEngine';
import {DetailButton,  RecordFields, SheetDialog} from "./Worksheet";
import {TrendChart} from "./TrendChart";
import {Table} from './Table';
import type {Data,Row} from './workbook';
import {buildPlanInput,type PlanOptions} from './planning-input';
import {monthName} from './analysis';
import {ForecastReview, type ForecastResult} from "./ForecastReview";

type EngineView={busy:boolean;message:string;error:string;cancel:()=>void};
function Progress({engine}:{engine:EngineView}){return <>{engine.message&&<div className="sc-engine-status" role="status"><span className={engine.busy?'sc-pulse':''}/>{engine.message}{engine.busy&&<button onClick={engine.cancel}>Cancel</button>}</div>}{engine.error&&<p className="sc-error" role="alert">{engine.error}</p>}</>}

function NumberField({label,value,set,min=0,max=100000000,step=1}:{label:string;value:number;set:(n:number)=>void;min?:number;max?:number;step?:number}){
 const id = useId();
 return <div className="sc-field"><span id={id}><TermHelp term={label}/></span><input aria-labelledby={id} type="number" value={value} min={min} max={max} step={step} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n))set(Math.max(min,Math.min(max,n)));}}/></div>;
}
function calendarMonth(value: string) {
 const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
 return match ? Number(match[1])*12 + Number(match[2])-1 : NaN;
}
export function AdvancedForecast({skuSelector, horizonSelector, months, horizon, availableEnd, sku, site, unit}:{
 skuSelector:ReactNode; horizonSelector:ReactNode; months:number[][]; horizon:number;
 availableEnd:number; sku:string; site:string; unit:string;
}){
 const first = months[0]?.[0] ?? availableEnd;
 const today = new Date();
 const currentMonth = today.getUTCFullYear()*12 + today.getUTCMonth();
 const defaultEnd = Math.max(first, Math.min(currentMonth-1, availableEnd));
 const [from,setFrom] = useToolSetting(["Advanced.from", sku, site, unit], () => monthName(Math.max(first, defaultEnd-239)));
 const [through,setThrough] = useToolSetting(["Advanced.through", sku, site, unit], () => monthName(defaultEnd));
 const start = calendarMonth(from), lastMonth = calendarMonth(through);
 const length = lastMonth-start+1;
 const validation = !from || !through ? "Choose both history months."
   : !Number.isFinite(length) || start < first || lastMonth > availableEnd || start > lastMonth
   ? "Choose a start and end month in chronological order within the available history."
   : length < 8 || length > 240 ? "Select 8 to 240 months of history to fit and test a forecast." : "";
 const observations = useMemo(() => new Map(months.map(([month,quantity])=>[month,quantity])), [months]);
 const values = useMemo(() => validation ? [] : Array.from({length}, (_,i)=>observations.get(start+i) ?? 0),
   [observations, start, length, validation]);
 const gaps = values.reduce((count,_,i)=>count + Number(!observations.has(start+i)),0);
 const dependency = JSON.stringify([values,horizon,sku,site,from,through,unit]);
 const engine=useEngine<ForecastResult>(dependency);
 const [saved,setSaved] = useToolSetting<{signature:string; result:ForecastResult} | null>(["last-forecast",sku,site,unit], null);
 const result = saved?.signature === dependency ? saved.result : null;
 const validRange = Number.isInteger(length) && length >= 1 && length <= 240 && start >= first && lastMonth <= availableEnd;
 const observed = validRange ? Array.from({length}, (_,i)=>observations.get(start+i) ?? 0) : [];
 return <section className="fc-desk" aria-label="Demand forecast">
   <aside className="fc-parameters">
     <h2>Forecast Parameters</h2>
     <div className="fc-fields">
       {skuSelector}
       <label>History From<input type="month" min={monthName(first)} max={monthName(availableEnd)}
         value={from} onChange={e=>setFrom(e.target.value)}/></label>
       <label>History Through<input type="month" min={monthName(first)} max={monthName(availableEnd)}
         value={through} onChange={e=>setThrough(e.target.value)}/></label>
       {horizonSelector}
     </div>
     {validation && <p role="status">{validation}</p>}
     {!validation && gaps > 0 && <p>{gaps} {gaps===1?"month has":"months have"} no sales records and counts as zero.</p>}
     {lastMonth === currentMonth && <p>The current month may be incomplete.</p>}
     <button type="button" className="fc-run" style={{"--circuit-pattern":`url("${asset('/circuit-traces.svg')}")`} as CSSProperties}
       disabled={engine.busy || !!validation} onClick={()=>engine.run({task:"forecast",values,horizon},output=>setSaved({signature:dependency,result:output}))}>
       {engine.busy ? "Calculating…" : "Generate Forecast"}</button>
     {(engine.busy || engine.error || (!result && engine.message)) && <Progress engine={engine}/>}
   </aside>
   <ForecastReview key={dependency} result={result} values={observed} sku={sku} site={site} unit={unit} lastMonth={lastMonth} horizon={horizon}/>
 </section>;
}
type ClusterResult = {model:string;weak:boolean;overlap:number;population:Row;summary:Row[];rows:Row[];comparison:Row[]};
export function AdvancedClusters({rows,basisAllowed}:{rows:Row[];basisAllowed:boolean}){
 const engine=useEngine<ClusterResult>(rows);
 const [group,setGroup]=useState("");
 const result=engine.result;
 const basis="Revenue" in (rows[0]??{})?"Revenue":"Quantity";
 const eligible=basisAllowed && rows.length>=12 && rows.length<=10000;
 return <>
   <p>Compare accounts by days since purchase, order count and total {basis.toLowerCase()} in the selected scope.</p>
   {!eligible && <p role="status">{!basisAllowed?"Comparable revenue or a common quantity unit is required.":"Pattern discovery requires 12 to 10,000 accounts."}</p>}
   <button disabled={!eligible||engine.busy} onClick={()=>{setGroup("");engine.run({task:"cluster",rows});}}>Discover customer groups</button>
   <Progress engine={engine}/>
   {result && <>
     {result.weak && <p role="status">These groups overlap or change between runs. Use the account segments for planning decisions.</p>}
     {result.overlap>=.8 && <p role="status">Membership closely matches the existing account segments. This grouping adds little additional separation.</p>}
     <p>Median across all {rows.length} accounts · {Object.entries(result.population).map(([k,v])=>k+" "+Number(v).toLocaleString()).join(" · ")}</p>
     {result.summary.map(row=><section key={String(row.Cluster)} className="iw-pattern">
       <div><strong>{row.Pattern}</strong><span>{row.Accounts} accounts · {row.Cluster}</span></div>
       <p>Median {row["Days since purchase"]} days since purchase · {row.Orders} orders · {Number(row[basis]).toLocaleString()} {basis.toLowerCase()}</p>
       <button aria-pressed={group===row.Cluster} onClick={()=>setGroup(String(row.Cluster))}>View Accounts · {row.Cluster}</button>
     </section>)}
     {result.rows.some(r=>r.Cluster==="Noise / unassigned")&&<button onClick={()=>setGroup("Noise / unassigned")}>View Unassigned Accounts</button>}
     {group && <Table compact title={group+" Accounts"} rows={result.rows.filter(r=>r.Cluster===group)} columns={["Customer","Segment","Recency (days)","Orders",basis]}/>}
     <DetailButton title="Model Details"><p>{result.model} · Selected by group separation and share of accounts assigned. Group descriptions compare medians with the selected population.</p><Table compact title="Model Evaluation" rows={result.comparison}/></DetailButton>
   </>}
 </>;
}
const defaults:PlanOptions={days:56,window:90,lead:14,reviewDays:7,service:95,holding:25,orderCost:50,budget:null,fillTarget:95,useConstraints:false,useLeadVariation:false};
type PlanResult={review:Row[];schedule:Row[];solver:string;gap:number|null;spend:number;notes:string[]};
export function AdvancedPlanning({data}:{data:Data}){
 const [options,setOptions]=useToolSetting("Advanced.options", defaults);
  const [prefs,setPrefs] = useToolSetting<Record<string,string>>("Advanced.prefs", {});
  const [budgetOn,setBudgetOn] = useToolSetting("Advanced.budgetOn", false);
  const [budget,setBudget] = useToolSetting("Advanced.budget", 10000);
  const [confirmed,setConfirmed] = useToolSetting("Advanced.confirmed", false);
 const effective=useMemo(()=>({...options,budget:budgetOn?budget:null}),[options,budgetOn,budget]);

 const input=useMemo(()=>{try{return {items:buildPlanInput(data,effective,prefs),error:''};}catch(e){return {items:[],error:e instanceof Error?e.message:'Review data'};}},[data,effective,prefs]);
 const supplierGroups=useMemo(()=>{const map=new Map<string,{item:string;location:string;names:string[]}>();for(const s of data.stock){const k=JSON.stringify([s.item,s.location]);const r=map.get(k)??{item:s.item,location:s.location,names:[]};if(!r.names.includes(s.supplier))r.names.push(s.supplier);map.set(k,r);}return [...map].filter(([,r])=>r.names.length>1);},[data]);
 function set<K extends keyof PlanOptions>(k:K,v:PlanOptions[K]){setOptions(o=>({...o,[k]:v}));}
 const [policyOpen,setPolicyOpen]=useState(false);
 const [target,setTarget]=useToolSetting("portfolio-fill-target",95);
 const [reviewed,setReviewed]=useState<Row|null>(null);
 const planningDates=useMemo(()=>new Set(input.items.map(item=>item.planningDate)),[input]);
 const signature=useMemo(()=>JSON.stringify([input.items,effective]),[input,effective]);
 const [saved,setSaved]=useToolSetting<{signature:string;plan:PlanResult;buffers?:number[]}|null>("planned-orders",null);
 const active=saved?.signature===signature && confirmed?saved:null;
 const output=active?.plan;
 const items=useMemo(()=>active?.buffers?input.items.map((item,i)=>({...item,policyBuffer:active.buffers![i]})):input.items,[input,active]);
 const engine=useEngine<PlanResult>(signature);
 const policyKey=useMemo(()=>({items,target,signature,confirmed}),[items,target,signature,confirmed]);
 const safety=useEngine<{rows:Row[];achieved:number;cost:number;notes:string[];plan:PlanResult}>(policyKey);
 const ready=confirmed && !!input.items.length && !input.error && !engine.busy && !safety.busy;
 function calculate(standard=false){
   setReviewed(null);
   engine.run({task:"plan",items:standard?input.items:items,options:effective},plan=>{
     setSaved({signature,plan,buffers:standard?undefined:active?.buffers});
   });
 }
 function dated(row:Row):Row{
   const day=row["Order by day"];
   return {...row,"Order By":typeof day==="number" && row["Planning date"]?new Date(Date.parse(String(row["Planning date"]))+day*86400000).toISOString().slice(0,10):null};
 }
 const summary=useMemo(()=>{const map=new Map<string,Row>();for(const r of output?.review??[]){if(Number(r['Order units'])<=0)continue;const key=JSON.stringify([r.Supplier,r.Warehouse]);const v=map.get(key)??{Supplier:r.Supplier,Warehouse:r.Warehouse,'SKU lines':0,'Known purchase cost':0,'Uncosted lines':0};v['SKU lines']=Number(v['SKU lines'])+1;v['Known purchase cost']=Number(v['Known purchase cost'])+Number(r['Order cost']??0);if(r['Order cost']===null)v['Uncosted lines']=Number(v['Uncosted lines'])+1;map.set(key,v);}return [...map.values()];},[output]);
 const readyRows=useMemo(()=>input.items.map(r=>({Item:r.item,Warehouse:r.location||"Unspecified","On hand":r.stock,"Daily demand":r.mean,"Lead days":r.lead,Supplier:r.supplier||"Unassigned"})),[input]);
 const projection=reviewed && !String(reviewed.Status).startsWith("Demand history needed") && reviewed["On hand"]!=null && !(reviewed.Inbound && reviewed["Inbound due day"]==null)
   ? Array.from({length:options.days},(_,index)=>{
       const day=index+1;
       const inbound=reviewed["Inbound due day"]!=null && day>=Number(reviewed["Inbound due day"])?Number(reviewed.Inbound):0;
       const purchase=day>=Number(reviewed["Planned arrival day"])?Number(reviewed["Order units"]):0;
       return Number(reviewed["On hand"])-Number(reviewed.Backorders)+inbound+purchase-day*Number(reviewed["Daily demand"]);
     }):[];
 return <section className="iw-work"><div className="iw-desk">
 <aside className="iw-rail"><h2>Planning Parameters</h2>
 <NumberField label="Demand window · days" value={options.window} min={7} max={730} set={v=>set('window',Math.round(v))}/>
 <NumberField label="Default lead time · days" value={options.lead} min={0} max={365} set={v=>set('lead',v)}/>
 <NumberField label="Review Interval (Days)" value={options.reviewDays} min={1} max={90} set={v=>set('reviewDays',Math.round(v))}/>
 <NumberField label="Cycle Service Level (%)" value={options.service} min={80} max={99.9} step={.1} set={v=>set('service',v)}/>
 <NumberField label="Projection · days" value={options.days} min={7} max={366} set={v=>set('days',Math.round(v))}/>
 <DetailButton title="Supplier & Cost Settings">
 <label className="sc-check"><input type="checkbox" checked={options.useConstraints} onChange={e=>set('useConstraints',e.target.checked)}/>Apply uploaded MOQ, pack size and supplier capacity</label>
 <label className="sc-check"><input type="checkbox" checked={options.useLeadVariation} onChange={e=>set('useLeadVariation',e.target.checked)}/>Include uploaded lead-time standard deviation</label>
 <label className="sc-check"><input type="checkbox" checked={budgetOn} onChange={e=>setBudgetOn(e.target.checked)}/>Limit this purchasing decision to a budget</label>
 <div className="sc-controls">{budgetOn&&<NumberField label="Purchasing budget · currency units" value={budget} set={setBudget} step={.01}/>}
 <NumberField label="Annual holding cost · %" value={options.holding} min={.1} max={100} step={.1} set={v=>set('holding',v)}/>
 <NumberField label="Cost per order · currency units" value={options.orderCost} min={.01} set={v=>set('orderCost',v)} step={.01}/></div>
 <p>Optional stock columns: Unit Cost, MOQ, Pack Size, Supplier Capacity, Lead Time SD, On Order, Backorders, Inbound Due Days. Capacity is the maximum units available for this purchase decision. Inbound Due Days is measured from the stock snapshot date. Undated balances use the latest sale at that location. Enter one balance and one aggregate inbound receipt per SKU / warehouse, repeated consistently across supplier quotes.</p>
 <p>Missing MOQ / capacity means unrestricted; pack size defaults to 1; lead-time deviation defaults to 0. Unit Cost is required for cost optimization; selling price is never substituted.</p>
 </DetailButton>
 {supplierGroups.length>0&&<DetailButton title="Select Suppliers" label={`Select Suppliers (${supplierGroups.length})`}><button onClick={()=>{const next={...prefs};for(const [key,r] of supplierGroups){const quotes=data.stock.filter(s=>s.item===r.item&&s.location===r.location&&s.cost!==null&&s.cost!==undefined&&s.cost>0).sort((a,b)=>a.cost!-b.cost!);if(quotes.length)next[key]=quotes[0].supplier;}setPrefs(next);}}>Select lowest quoted unit costs</button><p>This chooses by unit cost only. Review lead time, capacity and supplier suitability before calculating.</p><div className="sc-supplier-grid">{supplierGroups.map(([key,r])=><label key={key}>{r.item} · {r.location||'Unspecified'}<select value={prefs[key]??''} onChange={e=>setPrefs({...prefs,[key]:e.target.value})}><option value="">Choose supplier</option>{r.names.map(n=><option key={n} value={n}>{n||'Unnamed supplier'}</option>)}</select></label>)}</div></DetailButton>}
 <label className="sc-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm dates and locations are complete, missing days mean zero demand, and costs use one currency.</label>
 {input.error&&<p role="alert">{input.error}</p>}
 <button className="iw-run" disabled={!ready} onClick={()=>calculate()}>Calculate Planned Orders</button>
 <button className="iw-secondary" aria-haspopup="dialog" onClick={()=>setPolicyOpen(true)}>Safety Stock Policy</button>
 <Progress engine={engine}/>
 </aside>
 <div className="iw-main">
 {planningDates.size>0&&<p className="iw-meta">{planningDates.size===1?"Planning date "+[...planningDates][0]:"Planning dates vary by balance"} · {active?.buffers?"Applied portfolio buffers":"Standard safety stock"}</p>}
 {input.items.some(r=>r.observations<30)&&<p className="sc-warning">Some items have fewer than 30 days of history. Variability estimates may be unreliable.</p>}
 {output?<><Table title="Planned Orders" rows={output.review.map(dated)} columns={["Item","Warehouse","Reason","Status","Order By","Order units","Supplier"]} review={setReviewed}/>
   <div className="iw-toolbar"><DetailButton title="Supplier Purchasing Summary">{summary.length?<Table compact title="Purchase Totals" rows={summary}/>:<p>No purchase lines in this plan.</p>}</DetailButton>
   <DetailButton title="Inventory Projection"><Table compact title="Projected Balances" rows={output.schedule}/></DetailButton>
   <DetailButton title="Calculation Notes"><p>{output.solver}{output.gap!==null&&" · Optimality gap "+(output.gap*100).toFixed(3)+"%"}</p>{output.notes.map(n=><p key={n}>{n}</p>)}</DetailButton></div></>
   :<section className="iw-panel"><h2>Planned Orders</h2>
     {readyRows.length?<Table compact title="Planning Inputs" rows={readyRows}/>:<p>Resolve the planning inputs to preview item-location balances.</p>}</section>}
 {reviewed&&output&&<SheetDialog title={String(reviewed.Item)+" · "+reviewed.Warehouse} close={()=>setReviewed(null)}>
   {projection.length>0&&<TrendChart title="Projected Inventory Balance" period="Day" labels={projection.map((_,i)=>String(i+1))} unit={data.stock.find(r=>r.item===reviewed.Item && (r.location||"Unspecified")===reviewed.Warehouse)?.unit||"Units"}
     series={[{name:"Projected balance",values:projection}]}/>}
   <RecordFields row={reviewed}/></SheetDialog>}
 </div></div>
 {policyOpen && <SheetDialog title="Safety Stock Policy" close={()=>setPolicyOpen(false)}>
   <p>Active policy · {active?.buffers?"Portfolio buffers":"Cycle service level ("+options.service+"%)"}</p>
   <p>Compare the current policy with buffers that minimize annual holding cost for a demand-weighted fill rate. Individual items can fall below the overall target.</p>
   <NumberField label="Target Fill Rate (%)" value={target} min={80} max={99} set={setTarget}/>
   {!confirmed && <p>Confirm the planning assumptions before comparing policies.</p>}
   <button disabled={!ready} onClick={()=>safety.run({task:"policy",items,options:{...effective,fillTarget:target}})}>Compare Buffers</button>
   <Progress engine={safety}/>
   {safety.result && <><p>Estimated fill {safety.result.achieved.toFixed(2)}% · Annual buffer holding cost {safety.result.cost.toLocaleString(undefined,{maximumFractionDigits:2})}</p>
     <Table compact title="Policy Comparison" rows={safety.result.rows} columns={["Item","Warehouse","Current buffer","Safety units","Approx. item fill %","Current order","Proposed order","Order change"]}/>
     <button disabled={!ready} onClick={()=>{const result=safety.result!;setSaved({signature,plan:result.plan,buffers:result.rows.map(r=>Number(r["Safety units"]))});setPolicyOpen(false);setReviewed(null);}}>Apply to Planned Orders</button></>}
   {active?.buffers && <button disabled={!ready} onClick={()=>{calculate(true);setPolicyOpen(false);}}>Restore Standard Policy</button>}
 </SheetDialog>}
 </section>;
}

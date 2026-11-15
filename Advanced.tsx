import {useMemo, useState} from 'react';
import {useEngine} from './useEngine';
import {Table} from './Table';
import type {Data,Row} from './workbook';
import {buildPlanInput,type PlanOptions} from './planning-input';
import {monthName} from './analysis';
import {TrendChart} from './TrendChart';

type EngineView={busy:boolean;message:string;error:string;cancel:()=>void};
function Progress({engine}:{engine:EngineView}){return <>{engine.message&&<div className="sc-engine-status" role="status"><span className={engine.busy?'sc-pulse':''}/>{engine.message}{engine.busy&&<button onClick={engine.cancel}>Cancel</button>}</div>}{engine.error&&<p className="sc-error" role="alert">{engine.error}</p>}</>}
function Notes({notes}:{notes:string[]}){return <details className="sc-method"><summary>Methods, Assumptions & Limitations</summary>{notes.map(n=><p key={n}>{n}</p>)}</details>}
function NumberField({label,value,set,min=0,max=100000000,step=1}:{label:string;value:number;set:(n:number)=>void;min?:number;max?:number;step?:number}){
 return <label>{label}<input type="number" value={value} min={min} max={max} step={step} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n))set(Math.max(min,Math.min(max,n)));}}/></label>;
}
export function AdvancedForecast({values,horizon,lastMonth,sku}:{values:number[];horizon:number;lastMonth:number;sku:string}){
 const [confirmed,setConfirmed]=useState(false);
 const dependency=JSON.stringify([values,horizon,sku,confirmed]);
 const engine=useEngine<{model:string;validation:Row[];test:Row[];forecast:Row[];testRows:Row[];notes:string[];weak:boolean}>(dependency);
 return <section className="sc-advanced"><div className="sc-section-title"><span className="sc-eyebrow">VALIDATE BEFORE YOU PLAN</span><h2>Forecast Laboratory</h2></div>
 <p>Compare statistical models against simple baselines. Selection uses rolling historical validation; a separate final period checks performance on unseen demand.</p>
 <label className="sc-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>History contains complete months; missing months represent zero demand, not missing records or stockouts.</label>
 <div className="sc-controls"><button className="sc-primary" disabled={engine.busy||values.length<8||values.length>240||!confirmed} onClick={()=>engine.run({task:'forecast',values,horizon})}>Compare forecasting models</button><span className="sc-muted">{values.length} months · {horizon}-month forecast</span></div>
 {values.length<8&&<p>Advanced comparison needs at least eight complete months. Keep collecting history; no accuracy claim is made for shorter series.</p>}
 {values.length>240&&<p>Limit the forecasting history to 240 months.</p>}
 <Progress engine={engine}/>
 {engine.result&&<><div className="sc-result-banner"><span>Selected model</span><strong>{engine.result.model}</strong><p>{engine.result.weak?'The selected model underperformed the naive reference on the final test. Review before using this forecast.':'Review the validation and final test results before adopting the forecast.'}</p></div>
 <TrendChart title="Final Test · Actual Demand Versus Forecast (Units)" series={[{name:'Actual demand',values:engine.result.testRows.map(r=>Number(r.Actual)),color:'#b5dac1'},{name:'Held-out forecast',values:engine.result.testRows.map(r=>Number(r.Forecast)),color:'#c5a876'}]}/>
 <Table title="Forecast Model Comparison" rows={engine.result.validation}/><Table title="Untouched Test Performance" rows={engine.result.test}/>
 <Table title="Monthly Forecast" rows={engine.result.forecast.map((r,i)=>({Month:monthName(lastMonth+i+1),'Forecast units':r['Forecast units']}))}/>
 <Table title="Final Test Actuals" rows={engine.result.testRows.map((r,i)=>({Month:monthName(lastMonth-engine.result!.testRows.length+i+1),Actual:r.Actual,Forecast:r.Forecast}))}/><Notes notes={engine.result.notes}/></>}
 </section>;
}
export function AdvancedClusters({rows}:{rows:Row[]}){
 const engine=useEngine<{model:string;weak:boolean;summary:Row[];rows:Row[];comparison:Row[];notes:string[]}>(rows);
 return <section aria-label="Customer group analysis"><p>Compare K-means, Gaussian mixtures and density-based groups. Small or weak groups are flagged; outliers remain unassigned.</p>
 <button className="sc-primary" disabled={engine.busy||rows.length<12||rows.length>10000} onClick={()=>engine.run({task:'cluster',rows})}>Discover customer groups</button>
 {rows.length<12&&<p>At least 12 customers are needed for clustering. RFM analysis is available in Customer segmentation.</p>}
 <Progress engine={engine}/>{engine.result&&<><div className="sc-result-banner"><span>{engine.result.weak?'Exploratory grouping · weak separation or stability':'Selected grouping · review before use'}</span><strong>{engine.result.model}</strong></div><Table title="Customer Group Profiles" rows={engine.result.summary}/><Table title="Cluster Model Comparison" rows={engine.result.comparison}/><Table title="Customer Group Assignments" rows={engine.result.rows}/><Notes notes={engine.result.notes}/></>}
 </section>;
}
const defaults:PlanOptions={days:56,window:90,lead:14,reviewDays:7,service:95,holding:25,orderCost:50,budget:null,fillTarget:95,useConstraints:false,useLeadVariation:false};
type PlanResult={review:Row[];schedule:Row[];solver:string;gap:number|null;spend:number;notes:string[]};
export function AdvancedPlanning({data,mode="plan"}:{data:Data;mode?:"plan"|"portfolio"}){
 const [options,setOptions]=useState(defaults),[prefs,setPrefs]=useState<Record<string,string>>({}),[budgetOn,setBudgetOn]=useState(false),[budget,setBudget]=useState(10000),[confirmed,setConfirmed]=useState(false);
 const effective=useMemo(()=>({...options,budget:budgetOn?budget:null}),[options,budgetOn,budget]);
 const dependency=useMemo(()=>({data,effective,prefs,confirmed}),[data,effective,prefs,confirmed]);
 const engine=useEngine<PlanResult>(dependency),safety=useEngine<{rows:Row[];achieved:number;cost:number;notes:string[]}>(dependency);
 const input=useMemo(()=>{try{return {items:buildPlanInput(data,effective,prefs),error:''};}catch(e){return {items:[],error:e instanceof Error?e.message:'Review data'};}},[data,effective,prefs]);
 const supplierGroups=useMemo(()=>{const map=new Map<string,{item:string;location:string;names:string[]}>();for(const s of data.stock){const k=JSON.stringify([s.item,s.location]);const r=map.get(k)??{item:s.item,location:s.location,names:[]};if(!r.names.includes(s.supplier))r.names.push(s.supplier);map.set(k,r);}return [...map].filter(([,r])=>r.names.length>1);},[data]);
 function set<K extends keyof PlanOptions>(k:K,v:PlanOptions[K]){setOptions(o=>({...o,[k]:v}));}
 const summary=useMemo(()=>{const map=new Map<string,Row>();for(const r of engine.result?.review??[]){if(Number(r['Order units'])<=0)continue;const key=JSON.stringify([r.Supplier,r.Warehouse]);const v=map.get(key)??{Supplier:r.Supplier,Warehouse:r.Warehouse,'SKU lines':0,'Known purchase cost':0,'Uncosted lines':0};v['SKU lines']=Number(v['SKU lines'])+1;v['Known purchase cost']=Number(v['Known purchase cost'])+Number(r['Order cost']??0);if(r['Order cost']===null)v['Uncosted lines']=Number(v['Uncosted lines'])+1;map.set(key,v);}return [...map.values()];},[engine.result]);
 const ready=confirmed&&!!input.items.length&&!input.error&&!engine.busy&&!safety.busy;
 return <>
 <section className="sc-panel"><span className="sc-eyebrow">01 / PLANNING POLICY</span><h2>Set Your Operating Assumptions</h2>
 <div className="sc-controls">
 <NumberField label="Demand window · days" value={options.window} min={7} max={730} set={v=>set('window',Math.round(v))}/>
 <NumberField label="Default lead time · days" value={options.lead} min={0} max={365} set={v=>set('lead',v)}/>
 <NumberField label="Review interval · days" value={options.reviewDays} min={1} max={90} set={v=>set('reviewDays',Math.round(v))}/>
 <NumberField label="Cycle service target · %" value={options.service} min={80} max={99.9} step={.1} set={v=>set('service',v)}/>
 <NumberField label="Projection · days" value={options.days} min={7} max={366} set={v=>set('days',Math.round(v))}/>
 </div>
 <p className="sc-muted">Each SKU / warehouse is planned independently. Demand includes zero-sales days from the first recorded sale to the dataset’s latest date, capped by your window.</p>
 <label className="sc-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Dates and warehouse labels are complete; missing days represent zero demand, and all costs use one currency.</label>
 <details className="sc-method"><summary>Optional Supplier & Financial Constraints</summary>
 <label className="sc-check"><input type="checkbox" checked={options.useConstraints} onChange={e=>set('useConstraints',e.target.checked)}/>Apply uploaded MOQ, pack size and supplier capacity</label>
 <label className="sc-check"><input type="checkbox" checked={options.useLeadVariation} onChange={e=>set('useLeadVariation',e.target.checked)}/>Include uploaded lead-time standard deviation</label>
 <label className="sc-check"><input type="checkbox" checked={budgetOn} onChange={e=>setBudgetOn(e.target.checked)}/>Limit this purchasing decision to a budget</label>
 <div className="sc-controls">{budgetOn&&<NumberField label="Purchasing budget · currency units" value={budget} set={setBudget} step={.01}/>}
 <NumberField label="Annual holding cost · %" value={options.holding} min={.1} max={100} step={.1} set={v=>set('holding',v)}/>
 <NumberField label="Cost per order · currency units" value={options.orderCost} min={.01} set={v=>set('orderCost',v)} step={.01}/></div>
 <p>Optional stock columns: Unit Cost, MOQ, Pack Size, Supplier Capacity, Lead Time SD, On Order, Backorders, Inbound Due Days. Capacity is the maximum units available for this purchase decision. Inbound Due Days is measured from the latest demand date. Enter one balance and one aggregate inbound receipt per SKU / warehouse, repeated consistently across supplier quotes.</p>
 <p>Missing MOQ / capacity means unrestricted; pack size defaults to 1; lead-time deviation defaults to 0. Unit Cost is required for cost optimization; selling price is never substituted.</p>
 </details>
 {supplierGroups.length>0&&<details open className="sc-method"><summary>Select Suppliers · {supplierGroups.length} Items Need A Choice</summary><button onClick={()=>{const next={...prefs};for(const [key,r] of supplierGroups){const quotes=data.stock.filter(s=>s.item===r.item&&s.location===r.location&&s.cost!==null&&s.cost!==undefined&&s.cost>0).sort((a,b)=>a.cost!-b.cost!);if(quotes.length)next[key]=quotes[0].supplier;}setPrefs(next);}}>Select lowest quoted unit costs</button><p>This chooses by unit cost only. Review lead time, capacity and supplier suitability before calculating.</p><div className="sc-supplier-grid">{supplierGroups.map(([key,r])=><label key={key}>{r.item} · {r.location||'Unspecified'}<select value={prefs[key]??''} onChange={e=>setPrefs({...prefs,[key]:e.target.value})}><option value="">Choose supplier</option>{r.names.map(n=><option key={n} value={n}>{n||'Unnamed supplier'}</option>)}</select></label>)}</div></details>}
 {input.error&&<p role="alert">{input.error}</p>}
 {input.items.some(r=>r.observations<30)&&<p className="sc-warning">Some items have fewer than 30 days of history. Variability estimates may be unreliable.</p>}
 {mode==='plan'&&<><button className="sc-primary" disabled={!ready} onClick={()=>engine.run({task:'plan',items:input.items,options:effective})}>Calculate replenishment plan</button><Progress engine={engine}/></>}
 </section>
 {mode==='plan'&&engine.result&&<><div className="sc-metrics"><div><span>Purchase Allocation</span><strong>{engine.result.spend.toLocaleString(undefined,{maximumFractionDigits:2})}</strong><small>Known costs · currency units</small></div><div><span>Planning Scope</span><strong>{engine.result.review.length}</strong><small>SKU / warehouse combinations</small></div><div><span>Solver Result</span><strong className="sc-small-value">{engine.result.solver}</strong><small>{engine.result.gap!==null?'Reported optimality gap: '+(engine.result.gap*100).toFixed(3)+'%':'Review constraints before purchasing'}</small></div></div><Table title="Purchase Decision" rows={engine.result.review}/><Table title="Supplier Purchasing Summary" rows={summary}/><Table title="Inventory Projection" rows={engine.result.schedule}/><Notes notes={engine.result.notes}/></>}
 {mode==='portfolio'&&<section className="sc-panel"><span className="sc-eyebrow">02 / OPTIONAL SCENARIO</span><h2>Safety-Stock Portfolio</h2><p>Explore the minimum buffer holding cost for an approximate demand-weighted fill target. This is a separate what-if result; it does not replace your purchase plan.</p><div className="sc-controls"><NumberField label="Portfolio fill target · %" value={options.fillTarget} min={80} max={99} set={v=>set('fillTarget',v)}/><button disabled={!ready} onClick={()=>safety.run({task:'safety',items:input.items,options:effective})}>Optimize safety-stock portfolio</button></div><Progress engine={safety}/>{safety.result&&<><div className="sc-result-banner"><span>Validated rounded solution</span><strong>{safety.result.achieved.toFixed(2)}% approximate portfolio fill</strong><p>Annual buffer holding cost: {safety.result.cost.toLocaleString(undefined,{maximumFractionDigits:2})} currency units</p></div><Table title="Safety-Stock Allocation" rows={safety.result.rows}/><Notes notes={safety.result.notes}/></>}</section>}
 </>;
}

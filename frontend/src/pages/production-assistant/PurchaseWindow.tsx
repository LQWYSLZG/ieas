import { DetailButton } from "../inventory-assistant/Worksheet";
import { useToolSetting } from "../../platform/workspace/tool-settings";
import type { planMaterials } from "./mrp";
import {shiftedDate} from "./finished-coverage";
type Purchase=ReturnType<typeof planMaterials>["purchases"][number];

export function purchaseWindow(purchase:Purchase, all:Purchase[], releaseDays:number, lifeDays:number) {
  const requirement=purchase.requirement;
  const latestArrival=shiftedDate(requirement.date,-releaseDays);
  // The guarantee is measured in elapsed calendar days after receipt. Use-by is inclusive.
  const earliestArrival=shiftedDate(requirement.date,-lifeDays);
  const useBy=shiftedDate(latestArrival,lifeDays);
  const consumable=all.filter(p=>p.requirement.component===requirement.component &&
    p.requirement.site===requirement.site && p.requirement.unit===requirement.unit &&
    p.requirement.date>=requirement.date && p.requirement.date<=useBy);
  const gap=consumable.reduce((sum,p)=>sum+(p.quantity??0),0);
  return {latestArrival,earliestArrival,useBy,orderBy:purchase.term?shiftedDate(latestArrival,-purchase.term.leadDays):null,
    residual:purchase.candidate===null || consumable.some(p=>p.quantity===null)?null:Math.max(0,purchase.candidate-gap)};
}
export default function PurchaseWindow({rows,all,snapshot,orderId}:{orderId?:string;rows:Purchase[];all:Purchase[];snapshot:string}) {
  const [selected,setSelected]=useToolSetting(["PurchaseWindow.selected", orderId], "0");
  const [release,setRelease] = useToolSetting(["PurchaseWindow.release", orderId], "");
  const [life,setLife] = useToolSetting(["PurchaseWindow.life", orderId], "");
  const [price,setPrice] = useToolSetting(["PurchaseWindow.price", orderId], "");
  const [currency,setCurrency] = useToolSetting(["PurchaseWindow.currency", orderId], "");
  const p=rows[Number(selected)]??rows[0];
  if(!p) return null;
  const valid=(s:string)=>/^\d+$/.test(s)&&Number(s)<=3650;
  const result=valid(release)&&valid(life)&&+life>=+release?purchaseWindow(p,all,+release,+life):undefined;
  return <DetailButton title="Ingredient Purchase Window">
    <div className="production-scenario"><label>Material Shortage<select value={selected} onChange={e=>{setSelected(e.target.value);setRelease("");setLife("");setPrice("");setCurrency("");}}>
      {rows.map((r,i)=><option key={i} value={i}>{r.requirement.component} · {r.requirement.site} · {r.requirement.date}</option>)}</select></label>
      <label>Receiving To Release (days)<input type="number" min="0" max="3650" value={release} onChange={e=>setRelease(e.target.value)}/></label>
      <label>Guaranteed Use-By (days after receipt)<input type="number" min="0" max="3650" value={life} onChange={e=>setLife(e.target.value)}/></label></div>
    {!result?<p>{valid(life)&&valid(release)&&+life<+release?"The guaranteed life ends before receiving and release can finish.":"Enter supplier-guaranteed remaining life and receiving time to assess this purchase."}</p>:<>
      <p>Receive between <strong>{result.earliestArrival}</strong> and <strong>{result.latestArrival}</strong> to cover the first use. Latest order date · {result.orderBy??"Supplier lead time needed"}.</p>
      {result.orderBy&&result.orderBy<snapshot&&<p role="status">The order deadline has passed as of {snapshot}.</p>}
      {p.findings.length>0&&<p>Supplier review · {p.findings.join(". ")}</p>}
      <p>At the latest arrival, guaranteed use runs through {result.useBy}. {result.residual===null?"Order quantity unresolved.":`${p.candidate} ${p.requirement.unit} pack-rounded purchase · ${Number(result.residual.toFixed(3))} ${p.requirement.unit} left after covering eligible shortages across the supplied schedule.`}</p>
      <div className="production-scenario"><label>Unit Cost<input type="number" min="0" step="any" value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label>Currency<input maxLength={3} value={currency} onChange={e=>setCurrency(e.target.value.toUpperCase())}/></label></div>
      {result.residual!==null&&price!==""&&Number.isFinite(+price)&&+price>=0&&/^[A-Z]{3}$/.test(currency)&&<p>Value of unallocated purchase quantity · {(result.residual*Number(price)).toLocaleString(undefined,{maximumFractionDigits:2})} {currency}</p>}
    </>}</DetailButton>;
}

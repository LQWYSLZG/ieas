import {readiness} from "./readiness";
import {rank,history} from "./analysis";
import type {Data, Stock, Row} from './workbook';
export type PlanOptions={days:number;window:number;lead:number;reviewDays:number;service:number;holding:number;orderCost:number;budget:number|null;fillTarget:number;useConstraints:boolean;useLeadVariation:boolean};
export function buildPlanInput(data:Data,opts:PlanOptions,prefs:Record<string,string>){
  const valid=data.sales.filter(s=>s.day!==null);
  if(!valid.length)throw Error('Dated demand is required. Use Excel dates or YYYY-MM-DD.');
  if(data.sales.some(s=>s.day===null))throw Error('Correct missing or invalid demand dates before planning.');
  if(!readiness(data).gates.planning)throw Error("Resolve dates, units or purchase currencies before planning.");
  const groups=new Map<string,typeof valid>();
  const siteDates=new Map<string,number>();
  for(const s of valid){siteDates.set(s.location,Math.max(siteDates.get(s.location)??-Infinity,s.day!));const k=JSON.stringify([s.item,s.location]);if(!groups.has(k))groups.set(k,[]);groups.get(k)!.push(s);}
  const items=[];
  for(const [key,rows] of groups){
    const {item,location}=rows[0];
    const matches=data.stock.filter(s=>s.item===item&&s.location===location);
    const snapshot=matches[0]?.snapshotDate;
    const asOf=snapshot?Date.parse(snapshot)/86400000:siteDates.get(location)!;
    const history=rows.filter(s=>s.day!<=asOf);
    const first=history.reduce((m,s)=>Math.min(m,s.day!),Infinity);
    const length=Math.max(0,Math.min(opts.window,asOf-first+1));
    const daily=Array.from({length},()=>0);
    for(const s of history)if(s.day!>asOf-length)daily[s.day!-(asOf-length+1)]+=s.qty;
    const mean=length?daily.reduce((a,b)=>a+b,0)/length:0;
    const std=length>1?Math.sqrt(daily.reduce((a,b)=>a+(b-mean)**2,0)/(length-1)):0;
    const supplierNames=[...new Set(matches.map(s=>s.supplier))];
    const chosen=prefs[key]??(supplierNames.length===1?supplierNames[0]:'');
    const quotes=matches.filter(s=>s.supplier===chosen);
    const quote:Partial<Stock>=quotes[0]??{};
    const stock=matches.length?matches[0].qty:null;
    const conflict=new Set(matches.map(s=>s.snapshotDate??null)).size>1 || new Set(matches.map(s=>s.qty)).size>1 || new Set(matches.map(s=>s.onOrder??0)).size>1 || new Set(matches.map(s=>s.backorders??0)).size>1 || new Set(matches.map(s=>s.dueDays??null)).size>1;
    if(supplierNames.length>1&&!chosen)throw Error(`Choose a supplier for ${item} / ${location||'Unspecified'}.`);
    if(quotes.length>1 && new Set(quotes.map(s=>JSON.stringify([s.lead,s.cost,s.pack,s.moq,s.capacity,s.leadStd]))).size>1)
      throw Error(`Conflicting supplier quotes for ${item}. Supply one quote per supplier / warehouse.`);
    items.push({item,location,planningDate:new Date(asOf*86400000).toISOString().slice(0,10),dateBasis:snapshot?'Stock snapshot':'Latest sale at this location',unit:rows.find(r=>r.unit)?.unit??quote.unit??"",mean,std,observations:length,lead:quote.lead??opts.lead,leadStd:opts.useLeadVariation?(quote.leadStd??0):0,
      stock,conflict,cost:quote.cost??null,supplier:chosen,moq:opts.useConstraints?(quote.moq??0):0,pack:opts.useConstraints?(quote.pack??1):1,
      capacity:opts.useConstraints?(quote.capacity??null):null,onOrder:matches[0]?.onOrder??0,backorders:matches[0]?.backorders??0,dueDays:matches[0]?.dueDays??null,
      priority:mean>0?1+Math.max(0,1-(stock??0)/Math.max(1,mean*(opts.lead+opts.reviewDays))):1});
  }
  return items;
}
// Equal RFM values receive equal scores; missing invoice IDs use a per-customer day fallback.
export function reliableCustomers(sales:Data['sales'], asOf?:number):Row[]{
  const valid=sales.filter(s=>s.day!==null&&s.customer);if(!valid.length)return[];
  const last=asOf??valid.reduce((m,s)=>Math.max(m,s.day!),-Infinity),money=valid.every(s=>s.value!==null);
  const groups=new Map<string,typeof valid>();
  for(const s of valid){if(!groups.has(s.customer))groups.set(s.customer,[]);groups.get(s.customer)!.push(s);}
  const values=[...groups].map(([name,g])=>({name,days:last-g.reduce((m,s)=>Math.max(m,s.day!),-Infinity),orders:new Set(g.map(s=>s.invoice?'id:'+s.invoice:'date:'+s.day)).size,value:g.reduce((v,s)=>v+(money?s.value!:s.qty),0)}));
  function score(v:number,key:'days'|'orders'|'value',reverse=false){
    const less=values.filter(r=>r[key]<v).length,equal=values.filter(r=>r[key]===v).length;
    const s=Math.min(5,Math.max(1,Math.ceil(5*(less+equal/2)/values.length)));return reverse?6-s:s;
  }
  return values.map(v=>{const r=score(v.days,'days',true),f=score(v.orders,'orders'),m=score(v.value,'value');
    const segment=r>=4&&f>=4?'Core accounts':r<=2&&f>=3?'Re-engage':r>=4&&f<=2?'Recent / low frequency':m>=4?'High value':'Develop';
    return {Customer:v.name,Segment:segment,'Recency (days)':v.days,Orders:v.orders,[money?'Revenue':'Quantity']:v.value,R:r,F:f,M:m,
      'RFM score / 100':Math.round((.3*r+.3*f+.4*m)*20),'Suggested action':segment==='Re-engage'?'Review purchase cadence with account owner':segment==='Core accounts'?'Review service commitments and retention':'Review account needs and growth opportunities'};
  }).sort((a,b)=>b['RFM score / 100']-a['RFM score / 100']);
}

export function portfolioRank(sales:Data['sales'],byValue=false){
 const quantity=rank(sales),base=rank(sales,byValue),end=quantity.reduce((m,r)=>Math.max(m,r.monthly[r.monthly.length-1]?.[0]??0),0);
 const total=base.reduce((m,r)=>m+r.total,0);let cumulative=0;
 return base.map(r=>{
  const monthly=quantity.find(q=>q.item===r.item)?.monthly??[],q=history(monthly,end),mean=q.reduce((a,b)=>a+b,0)/q.length;
  const cv=q.length>=2&&mean>0?Math.sqrt(q.reduce((a,b)=>a+(b-mean)**2,0)/(q.length-1))/mean:null;
  const prior=total>0?100*cumulative/total:100;cumulative+=r.total;
  return {...r,monthly,cv,xyz:cv===null?'—':cv<=.5?'X':cv<=1?'Y':'Z',abc:total<=0?'—':prior<80?'A':prior<95?'B':'C'};
 });
}

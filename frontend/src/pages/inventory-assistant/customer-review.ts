import type { Data, Row } from "./workbook";
import { reliableCustomers } from "./planning-input";

function quantile(sorted:number[], fraction:number){
  const index=(sorted.length-1)*fraction;
  const lower=Math.floor(index);
  return sorted[lower]+(sorted[Math.ceil(index)]-sorted[lower])*(index-lower);
}

export function customerReview(data:Data, sku:string){
  const dated=data.sales.filter(s=>s.day!==null);
  const asOf=dated.reduce((last,s)=>Math.max(last,s.day!),-Infinity);
  const sales=sku?dated.filter(s=>s.item===sku):dated;
  const days=new Map<string,Set<number>>();
  const revenue=sales.length>0 && sales.every(s=>s.value!==null);
  const units=new Set(sales.map(s=>s.unit||""));
  const comparable=revenue || units.size===1;
  const basis=revenue?"Revenue":"Quantity";
  const volumes=new Map<string,number>();
  let totalUnits=0;
  let total=0;
  for(const sale of sales){
    totalUnits+=sale.qty;
    volumes.set(sale.customer,(volumes.get(sale.customer)??0)+sale.qty);
    total+=revenue?sale.value!:sale.qty;
    if(!sale.customer)continue;
    const dates=days.get(sale.customer)??new Set<number>();
    dates.add(sale.day!);days.set(sale.customer,dates);
  }
  const rows:Row[]=reliableCustomers(sales,asOf).map(row=>{
    const dates=Array.from(days.get(String(row.Customer))!).sort((a,b)=>a-b);
    const gaps=dates.slice(1).map((d,i)=>d-dates[i]).sort((a,b)=>a-b);
    const enough=gaps.length>=3;
    const median=enough?quantile(gaps,.5):null;
    const upper=median===null?null:Math.ceil(Math.max(1.5*median,quantile(gaps,.75)+1.5*(quantile(gaps,.75)-quantile(gaps,.25))));
    const age=Number(row["Recency (days)"]);
    const volume=volumes.get(String(row.Customer))??0;
    return {...row,"Units purchased":units.size===1?volume:null,"Unit share (%)":units.size===1&&totalUnits>0?100*volume/totalUnits:null,"Share (%)":comparable&&total>0?Number(row[basis])*100/total:null,
      "Median interval (days)":median,"Review after (days)":upper,
      "Purchase dates":dates.length,"Order cadence":upper===null?"Insufficient history":age>upper?"Past usual interval":"Within usual interval"};
  });
  return {rows,basis,comparable,asOf,commonUnit:units.size===1,unit:Array.from(units)[0]};
}

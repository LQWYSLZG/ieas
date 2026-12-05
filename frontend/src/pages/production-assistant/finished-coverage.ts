import type {FinishedRequirement} from "../../platform/workspace/requirements";
import {analyzePlan, type ProductionPlan} from "./planning";

export function shiftedDate(date:string, days:number) {
  return new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
}
export function scheduledSupply(plan:ProductionPlan, need:FinishedRequirement) {
  return analyzePlan(plan).checks.filter(({line,issues})=>{
    const arrival=shiftedDate(line.date,line.transitDays??0);
    return line.sku===need.sku && (line.destination||line.site)===need.site && line.unit===need.unit &&
      line.status==="firm" && !issues.length && line.date>need.asOf && arrival<=need.horizonEnd;
  }).map(({line})=>({line,arrival:shiftedDate(line.date,line.transitDays??0)})).sort((a,b)=>a.arrival.localeCompare(b.arrival));
}
export function* projectedBalances(need:FinishedRequirement, batches:ReturnType<typeof scheduledSupply>, overlap:number) {
  // Credit confirmed inbound on its declared date. Suppress the same quantity of earliest
  // scheduled output to avoid double counting where order-level receipt IDs are unavailable.
  let skip=overlap;
  const arrivals=new Map<string,number>();
  for(const {line,arrival} of batches) {
    const duplicated=Math.min(skip,line.quantity);
    skip-=duplicated;
    arrivals.set(arrival,(arrivals.get(arrival)??0)+line.quantity-duplicated);
  }
  let completed = 0;
  for (let d = 0; d <= need.periodDays; d++) {
    const date = shiftedDate(need.asOf, d);
    const production = arrivals.get(date) ?? 0;
    const receipt = need.dueDays === d ? need.totalInbound : 0;
    const received = need.dueDays !== null && d >= need.dueDays ? need.totalInbound : 0;
    completed += production;
    const closing = need.stock + completed + received - need.backlog - need.dailyDemand*d;
    const demand = d === 0 ? 0 : need.dailyDemand;
    const backlog = d === 0 ? need.backlog : 0;
    yield { date, opening: d === 0 ? need.stock : closing + demand - receipt - production,
      demand, backlog, receipt, production, closing };
  }
}
export function remainingNeed(need:FinishedRequirement, batches:ReturnType<typeof scheduledSupply>, overlap:number) {
  let net = 0, first = "";
  for (const day of projectedBalances(need, batches, overlap)) {
    const deficit = Math.ceil(-day.closing * 1000 - 1e-7) / 1000;
    if (deficit > 0 && !first) first = day.date;
    net = Math.max(net, deficit);
  }
  return {quantity:need.unit==="EA"?Math.ceil(net):net,date:first};
}

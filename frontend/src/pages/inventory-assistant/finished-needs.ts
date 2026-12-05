import type { Data, Sale, Stock } from "./workbook";
import type { ForecastIntent } from "../../platform/workspace/requirements";
const dayMs = 86400000;
export const isoDay = (day: number) => new Date(day * dayMs).toISOString().slice(0,10);
export type Finding = {
  sku: string; site: string; unit: string; asOf: string; horizonEnd: string; needDate: string;
  quantity: number; inbound: number; totalInbound: number; demandSource: string;
  dailyDemand: number; gross: number; stock: number; backlog: number; firstShort: string; periodDays: number;
  quotes: Stock[]; missingUnit: boolean; inferredDate: boolean;
};
export type NeedsReview = { sku: string; site: string; reason: string };
type Group = { sku: string; site: string; sales: Sale[]; quotes: Stock[] };
const dayOf = (value: string) => Date.parse(value + "T00:00:00Z") / dayMs;
const roundUp = (n: number) => Math.ceil(n * 1000 - 1e-7) / 1000;

export function finishedNeeds(data: Data, horizon: number, forecast?: ForecastIntent, assumedDate?: string, blocked: {Item:string;Location:string}[] = []) {
  const groups = new Map<string, Group>();
  function group(sku: string, site: string) {
    const key = JSON.stringify([sku,site]);
    if (!groups.has(key)) groups.set(key,{sku,site,sales:[],quotes:[]});
    return groups.get(key)!;
  }
  for (const row of data.sales) group(row.item,row.location).sales.push(row);
  for (const row of data.stock) group(row.item,row.location).quotes.push(row);
  const issues: NeedsReview[] = [], findings: Finding[] = [];
  const coveredItems: {sku: string; site: string; horizonEnd: string}[] = [];
  let forecastWindow: {from:string; through:string; quantity:number; unit:string} | undefined;
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 180) throw Error("Choose a horizon between 1 and 180 days.");
  for (const {sku,site,sales,quotes} of groups.values()) {
    const issue = (reason: string) => issues.push({sku,site,reason});
    if (!site || !sales.length || !quotes.length) { issue(!site ? "Location missing" : !sales.length ? "Demand history missing" : "Finished stock balance missing"); continue; }
    if (blocked.some(row=>row.Item===sku && row.Location===site)) continue;
    const units = new Set([...sales,...quotes].map(row=>row.unit).filter(Boolean));
    if (units.size > 1 || sales.some(row=>row.day === null)) { issue(units.size > 1 ? "Conflicting demand and stock units" : "Demand date missing"); continue; }
    const distinct = new Set(quotes.map(q=>JSON.stringify([q.qty,q.snapshotDate,q.onOrder??0,q.dueDays??null,q.backorders??0])));
    if (distinct.size > 1) { issue("Stock or inbound balances disagree across rows"); continue; }
    const q = quotes[0], asOf = q.snapshotDate || assumedDate;
    if (!asOf || !Number.isInteger(dayOf(asOf))) { issue("Enter the as-of date for undated balances"); continue; }
    const start = dayOf(asOf), totalInbound = q.onOrder ?? 0;
    if (totalInbound > 0 && (!Number.isInteger(q.dueDays) || q.dueDays! < 0)) { issue("Open inbound needs a due date in whole days"); continue; }
    let days = horizon;
    const history = sales.filter(row=>row.day! <= start);
    const first = history.reduce((min,row)=>Math.min(min,row.day!),Infinity);
    const window = Math.min(90,start-first+1);
    const relevant = history.filter(row=>row.day! > start-window);
    const selectedForecast = forecast?.sku===sku && forecast.site===site ? forecast : undefined;
    let daily: number, demandSource: string;
    if (selectedForecast) {
      const firstDay = dayOf(selectedForecast.month+"-01");
      if (!Number.isInteger(firstDay) || !Number.isFinite(selectedForecast.quantity) || selectedForecast.quantity < 0) {
        issue("Choose a valid forecast month and a nonnegative quantity."); continue;
      }
      const monthEnd = new Date((firstDay+32)*dayMs);
      monthEnd.setUTCDate(0);
      const calendarDays = monthEnd.getUTCDate();
      const lastDay = firstDay + calendarDays - 1;
      if (start < firstDay-1) {
        issue(`The ${asOf} balance leaves a gap before the ${selectedForecast.month} forecast. Use a closing balance from ${isoDay(firstDay-1)} through ${isoDay(lastDay-1)}.`); continue;
      }
      if (start >= lastDay) {
        issue(`No forecast days remain after the ${asOf} balance. The selected forecast ends on ${isoDay(lastDay)}.`); continue;
      }
      // The balance closes the snapshot day. Keep the full month's daily rate
      // and project only future days, with receipts still relative to the snapshot.
      days=lastDay-start;
      daily=selectedForecast.quantity/calendarDays;
      forecastWindow={from:isoDay(start+1),through:isoDay(lastDay),quantity:daily*days,unit:units.values().next().value??"units"};
      demandSource=`${selectedForecast.model} forecast · ${selectedForecast.month} · ${days} of ${calendarDays} days projected at the monthly daily average`;
    } else {
      if (!relevant.length) { issue("No recent dated demand at the balance date"); continue; }
      daily = relevant.reduce((sum,row)=>sum+row.qty,0)/window;
      demandSource=window+"-day historical average · "+isoDay(start-window+1)+" to "+asOf;
    }
    let firstShort = "", peak = 0, peakInbound = 0;
    for (let d=0; d<=days; d++) {
      const inbound = totalInbound && d >= q.dueDays! ? totalInbound : 0;
      const gap = roundUp(d*daily + (q.backorders??0) - q.qty - inbound);
      if (gap > 0 && !firstShort) firstShort=isoDay(start+d);
      if (gap > peak) { peak=gap; peakInbound=inbound; }
    }
    if (!firstShort) { coveredItems.push({sku,site,horizonEnd:isoDay(start+days)}); continue; }
    findings.push({sku,site,unit:units.values().next().value??"", missingUnit:[...sales,...quotes].some(row=>!row.unit),
      inferredDate:!q.snapshotDate,asOf,horizonEnd:isoDay(start+days),needDate:firstShort,firstShort,
      quantity:units.has("EA")?Math.ceil(peak):peak,inbound:peakInbound,totalInbound,demandSource,stock:q.qty,backlog:q.backorders??0,
      dailyDemand:daily,gross:roundUp(daily*days),periodDays:days,quotes});
  }
  findings.sort((a,b)=>a.needDate.localeCompare(b.needDate)||a.sku.localeCompare(b.sku)||a.site.localeCompare(b.site));
  return {findings,issues,covered:coveredItems.length,coveredItems,forecastWindow};
}

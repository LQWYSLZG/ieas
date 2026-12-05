import { useSyncExternalStore } from "react";
import { getSharedData } from "../../pages/inventory-assistant/shared-data";
import type { Data } from "../../pages/inventory-assistant/workbook";

export type FinishedRequirement = {
  id: string; sku: string; site: string; unit: string; asOf: string; needDate: string; horizonEnd: string;
  dailyDemand:number; stock:number; backlog:number; gross:number; periodDays:number; dueDays:number|null;
  quantity: number; inbound: number; totalInbound: number; demandSource: string; kind: "make" | "buy";
};
export type ForecastIntent = { sku: string; site: string; month: string; model: string; quantity: number };
const tokens = new WeakMap<Data, number>();
let serial = 0;
export function inventorySourceToken(data: Data) {
  let token = tokens.get(data);
  if (!token) { token = ++serial; tokens.set(data, token); }
  return token;
}
// Each dataset owns its in-memory drafts. File replacement makes old deep links unavailable.
const drafts = new WeakMap<Data, Map<string, FinishedRequirement>>();
export type ForecastReviewInput = ForecastIntent & {id:string};
const forecasts = new WeakMap<Data, ForecastReviewInput>();
const listeners = new Set<() => void>();
function notify() { listeners.forEach(fn => fn()); }
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function setForecastIntent(intent: ForecastIntent) {
  const review = {...intent, id:crypto.randomUUID()};
  forecasts.set(getSharedData().data, review);
  notify();
  return review.id;
}
export function useForecastReview(id:string | null) {
  return useSyncExternalStore(subscribe, () => {
    const review=forecasts.get(getSharedData().data);
    return review?.id===id ? review : undefined;
  });
}
export function adjustForecastReview(id:string, quantity:number) {
  const data=getSharedData().data;
  const review=forecasts.get(data);
  if (review?.id!==id || !Number.isFinite(quantity) || quantity<0) return;
  forecasts.set(data,{...review,quantity,model:"Planner-adjusted"});
  notify();
}
export function openRequirement(input: Omit<FinishedRequirement,"id">) {
  const data = getSharedData().data;
  let entries = drafts.get(data);
  if (!entries) { entries = new Map(); drafts.set(data, entries); }
  const key = JSON.stringify([input.sku, input.site, input.asOf]);
  const previous = entries.get(key);
  const entry = { ...input, id: previous?.id ?? crypto.randomUUID() };
  entries.set(key, entry); notify();
  return entry;
}
export function useRequirement(id: string | null) {
  return useSyncExternalStore(subscribe, () => {
    const entries = drafts.get(getSharedData().data);
    return entries && Array.from(entries.values()).find(row => row.id === id);
  });
}
export function reviewedRequirements() {
  return Array.from(drafts.get(getSharedData().data)?.values()??[]);
}

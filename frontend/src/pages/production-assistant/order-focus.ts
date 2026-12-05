import { workspace } from "../../platform/workspace/store";
import { productionPlanId } from "./planning";

function activePlan() {
  const entry = workspace.list().find(row => row.id === productionPlanId);
  return entry?.kind === "production" ? entry : undefined;
}

// URL state contains only a version and row ordinal. All business identifiers stay in the workspace.
export function focusedOrder(params: URLSearchParams): string {
  const ref = /^(\d+)\.([1-9]\d*)$/.exec(params.get("batch") ?? "");
  const plan = activePlan();
  if (!plan || !ref || String(plan.version) !== ref[1]) return "";
  return plan.data.schedule[Number(ref[2]) - 1]?.id ?? "";
}

export function orderParams(params: URLSearchParams, id: string): URLSearchParams {
  const next = new URLSearchParams(params);
  const plan = activePlan();
  const index = id && plan ? plan.data.schedule.findIndex(line => line.id === id) : -1;
  next.delete("order");
  next.delete("batch");
  if (plan && index >= 0) next.set("batch", plan.version + "." + (index + 1));
  return next;
}

export function orderLink(view: "mrp" | "feasibility" | "mps" | "slots" | "bom", id: string) {
  return "?" + orderParams(new URLSearchParams({ view }), id).toString();
}

export function slotLink(view: "slots" | "mps", id: string, order: string) {
  const plan = activePlan();
  const next = orderParams(new URLSearchParams({ view }), order);
  const index = plan?.data.slots.findIndex(row => row.id === id) ?? -1;
  if (plan && index >= 0) next.set("slot", plan.version + "." + (index + 1));
  return "?" + next.toString();
}

export function focusedSlot(params: URLSearchParams) {
  const ref = /^(\d+)\.([1-9]\d*)$/.exec(params.get("slot") ?? "");
  const plan = activePlan();
  if (!plan || !ref || String(plan.version) !== ref[1]) return undefined;
  return plan.data.slots[Number(ref[2]) - 1];
}

export function materialLotLink(orderId: string, component: string) {
  const plan = activePlan();
  const order = plan?.data.schedule.find(o=>o.id===orderId);
  const recipe = order && plan?.data.boms.find(b=>b.sku===order.sku && b.revision===order.revision);
  const index = recipe?.components.findIndex(c=>c.id===component) ?? -1;
  if (index < 0) return undefined;
  const params = orderParams(new URLSearchParams({view:"materials-lots"}), orderId);
  params.set("component", String(index+1));
  return "?"+params;
}
export function focusedMaterial(params: URLSearchParams) {
  const plan = activePlan(), id = focusedOrder(params);
  const order = plan?.data.schedule.find(o=>o.id===id);
  const recipe = order && plan?.data.boms.find(b=>b.sku===order.sku && b.revision===order.revision);
  const component = recipe?.components[Number(params.get("component"))-1];
  return order && component ? { sku:component.id, site:order.site, unit:component.unit, date:order.date, order:id } : undefined;
}

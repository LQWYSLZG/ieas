import { evaluateLots, type LotImport } from "../inventory-assistant/lots";
import { analyzePlan, type ProductionPlan } from "./planning";
import { planMaterials } from "./mrp";

export type RunChange = {order: string; sku: string; revision: string; slot: string; quantity: number};
type EligibleLot = ReturnType<typeof evaluateLots>[number];
type Ledger = ReturnType<typeof planMaterials>["ledger"];

export function timingLots(stock: LotImport) {
  return evaluateLots(stock, stock.snapshotDate).filter(lot => lot.available > 0 && lot.useBy !== null)
    .sort((a,b) => a.useBy!.localeCompare(b.useBy!) || a.sku.localeCompare(b.sku));
}

export function timingScenario(plan: ProductionPlan, stock: LotImport, changes: RunChange[]) {
  const edits = new Map(changes.map(change => [change.order,change]));
  if (edits.size !== changes.length) throw Error("Choose one override per order.");
  const schedule = plan.schedule.map(line => {
    const change = edits.get(line.id);
    if (!change) return line;
    if (line.status !== "firm") throw Error("Select a firm order.");
    if (!Number.isFinite(change.quantity) || change.quantity <= 0 || change.quantity > 1e9 ||
      !/^\d+(\.\d{1,3})?$/.test(String(change.quantity))) throw Error("Enter a positive quantity up to 1 billion with at most three decimals.");
    const slot = plan.slots.find(row => row.id === change.slot);
    if (!slot || slot.status !== "confirmed" || slot.site !== line.site || slot.unit !== line.unit || slot.date < stock.snapshotDate)
      throw Error("Choose a confirmed slot at the order's site and in its output unit on or after the snapshot.");
    return {...line, sku: change.sku, revision: change.revision, quantity: change.quantity, slot:slot.id, date:slot.date};
  });
  const orderIds = new Set(schedule.map(line => line.id));
  if (changes.some(change => !orderIds.has(change.order))) throw Error("The selected order is missing.");
  const scenario = {...plan, schedule};
  const validation = analyzePlan(scenario);
  for (const check of validation.checks) {
    if (edits.has(check.line.id) && check.issues.length) throw Error(check.line.id + " · " + check.issues.join(". "));
  }
  return {plan:scenario, validation};
}

function lotPosition(lot: EligibleLot, ledger: Ledger) {
  let usedThousandths = 0;
  const allocations = ledger.flatMap(row => {
    if (row.component !== lot.sku || row.site !== lot.location || row.unit !== lot.unit) return [];
    return row.allocations.flatMap(entry => {
      if (entry.kind !== "Released Lot" || entry.supply.id !== lot.id) return [];
      usedThousandths += Math.round(entry.quantity * 1000);
      return [{order:row.order, date:row.date, quantity:entry.quantity}];
    });
  });
  return { used:usedThousandths/1000, remaining:(Math.round(lot.available*1000)-usedThousandths)/1000, allocations };
}

export function compareTiming(plan: ProductionPlan, stock: LotImport, changes: RunChange[], selectedLot: EligibleLot) {
  const draft = timingScenario(plan,stock,changes);
  const baseline = planMaterials(plan,stock);
  const candidate = planMaterials(draft.plan,stock);
  const selectedOrders = new Set(changes.map(change => change.order));
  const excluded = candidate.excluded.find(row => selectedOrders.has(row.order));
  if (excluded) throw Error(excluded.order + " · " + excluded.reason);
  return { baseline, candidate, draft, originalLot:lotPosition(selectedLot,baseline.ledger),
    proposedLot:lotPosition(selectedLot,candidate.ledger) };
}

import { evaluateLots, type LotImport } from "../inventory-assistant/lots";
import { analyzePlan, type ProductionPlan, type SourceRow } from "./planning";
import { planningFindings } from "../../platform/workspace/integrity";

export type SupplierTerm = {
  component: string;
  site: string;
  unit: string;
  supplier: string;
  leadDays: number;
  minimum: number;
  multiple: number;
  capacity: number;
  source: SourceRow;
};

export const materialKey = (component: string, site: string, unit: string) => JSON.stringify([component, site, unit]);

type Supply = { id: string; remaining: number; date: string; source: SourceRow };
type Allocation = { supply: Omit<Supply, "remaining">; kind: "Released Lot" | "Expected Receipt"; quantity: number };
type Requirement = {
  order: string; date: string; site: string; timeZone: string; component: string; unit: string;
  gross: number; source: SourceRow;
};

const scale = 1000;
const units = (quantity: number) => Math.round(quantity * scale);
function subtractCalendarDays(date: string, days: number) {
  const result = new Date(Date.parse(date) - days * 86400000).toISOString();
  return result.startsWith("-") ? null : result.slice(0, 10);
}

export function planMaterials(plan: ProductionPlan, inventory: LotImport) {
  const findings = planningFindings(plan, inventory);
  if (findings.length) throw Error(findings.map(row => `${row.Item} / ${row.Location}: ${row.Issue}. ${row.Action}`).join("\n"));
  const excluded: { order: string; date: string; reason: string }[] = [];
  const requirements: Requirement[] = [];
  const zones = new Map(plan.slots.map(slot => [slot.id, slot.timeZone]));
  const analysis = analyzePlan(plan);
  for (const { line, gross, issues } of analysis.checks) {
    const reason = line.status !== "firm" ? "Tentative order"
      : issues.length ? issues.join("; ")
      : line.date < inventory.snapshotDate ? "Production date precedes the inventory snapshot"
      : gross.some(entry => !Number.isSafeInteger(Math.ceil(entry.quantity * scale))) ? "Requirement exceeds supported precision"
      : null;
    if (reason) {
      excluded.push({ order: line.id, date: line.date, reason });
      continue;
    }
    for (const entry of gross) {
      const scaled = entry.quantity * scale;
      // Snap floating point noise at integer boundaries, then round demand up to stock precision.
      const nearest = Math.round(scaled);
      const quantity = nearest > 0 && Math.abs(scaled - nearest) <= Number.EPSILON * 4 * scaled ? nearest : Math.ceil(scaled);
      requirements.push({
        order: line.id, date: line.date, site: line.site, timeZone: zones.get(line.slot)!,
        component: entry.component.id, unit: entry.component.unit, gross: quantity, source: entry.component.source,
      });
    }
  }
  requirements.sort((a, b) => a.date.localeCompare(b.date) || a.order.localeCompare(b.order, "en-US"));

  const pools = new Map<string, { lots: Supply[]; receipts: Supply[]; lotIndex: number; receiptIndex: number }>();
  function pool(key: string) {
    let supply = pools.get(key);
    if (!supply) {
      supply = { lots: [], receipts: [], lotIndex: 0, receiptIndex: 0 };
      pools.set(key, supply);
    }
    return supply;
  }
  for (const lot of evaluateLots(inventory, inventory.snapshotDate)) {
    if (!lot.available) continue;
    pool(materialKey(lot.sku, lot.location, lot.unit)).lots.push({
      id: lot.id, remaining: units(lot.available), date: lot.useBy ?? "9999-12-31", source: lot.source,
    });
  }
  const receipts = [...inventory.receipts].sort((a, b) => a.expected.localeCompare(b.expected) || a.id.localeCompare(b.id, "en-US"));
  for (const receipt of receipts) {
    if (receipt.status !== "confirmed" || receipt.expected < inventory.snapshotDate) continue;
    pool(materialKey(receipt.sku, receipt.location, receipt.unit)).receipts.push({
      id: receipt.id, remaining: units(receipt.quantity), date: receipt.expected, source: receipt.source,
    });
  }

  const terms = new Map((plan.supplierTerms ?? []).map(term => [materialKey(term.component, term.site, term.unit), term]));
  const gaps = new Map<string, { requirement: Requirement; quantity: bigint }>();
  const ledger = requirements.map(requirement => {
    const key = materialKey(requirement.component, requirement.site, requirement.unit);
    const supply = pool(key);
    let remaining = requirement.gross;
    const allocations: Allocation[] = [];
    let fromLots = 0;
    let fromReceipts = 0;
    while (remaining && supply.lotIndex < supply.lots.length) {
      const lot = supply.lots[supply.lotIndex];
      if (lot.date < requirement.date || !lot.remaining) {
        supply.lotIndex++;
        continue;
      }
      const quantity = Math.min(remaining, lot.remaining);
      lot.remaining -= quantity;
      remaining -= quantity;
      fromLots += quantity;
      allocations.push({ supply: { id: lot.id, date: lot.date, source: lot.source }, kind: "Released Lot", quantity: quantity / scale });
    }
    while (remaining && supply.receiptIndex < supply.receipts.length) {
      const receipt = supply.receipts[supply.receiptIndex];
      if (receipt.date > requirement.date) break;
      if (!receipt.remaining) {
        supply.receiptIndex++;
        continue;
      }
      const quantity = Math.min(remaining, receipt.remaining);
      receipt.remaining -= quantity;
      remaining -= quantity;
      fromReceipts += quantity;
      allocations.push({ supply: { id: receipt.id, date: receipt.date, source: receipt.source }, kind: "Expected Receipt", quantity: quantity / scale });
    }
    if (remaining) {
      const gapKey = JSON.stringify([key, requirement.date]);
      const prior = gaps.get(gapKey);
      if (prior) prior.quantity += BigInt(remaining);
      else gaps.set(gapKey, { requirement, quantity: BigInt(remaining) });
    }
    return {
      ...requirement, gross: requirement.gross / scale, fromLots: fromLots / scale,
      fromReceipts: fromReceipts / scale, shortage: remaining / scale, allocations,
    };
  });

  const purchases = [...gaps.values()].map(({ requirement, quantity }) => {
    const term = terms.get(materialKey(requirement.component, requirement.site, requirement.unit));
    const orderBy = term ? subtractCalendarDays(requirement.date, term.leadDays) : null;
    let candidate: bigint | null = null;
    const findings: string[] = [];
    const withinPrecision = quantity <= BigInt(Number.MAX_SAFE_INTEGER);
    if (!withinPrecision) findings.push("Aggregate requirement exceeds supported precision");
    if (!term) findings.push("Supplier terms missing");
    else if (withinPrecision) {
      const minimum = BigInt(units(term.minimum));
      const multiple = BigInt(units(term.multiple));
      const basis = quantity > minimum ? quantity : minimum;
      candidate = (basis + multiple - 1n) / multiple * multiple;
      if (candidate > BigInt(Number.MAX_SAFE_INTEGER)) {
        candidate = null;
        findings.push("Rounded order quantity exceeds supported precision");
      }
      if (candidate !== null && candidate > BigInt(units(term.capacity))) findings.push("Exceeds supplier delivery capacity");
      if (!orderBy || orderBy < inventory.snapshotDate) findings.push("Order deadline precedes the inventory snapshot");
    }
    return {
      requirement, quantity: withinPrecision ? Number(quantity) / scale : null, term, orderBy, findings,
      candidate: candidate !== null ? Number(candidate) / scale : null,
    };
  });
  return { ledger, purchases, excluded };
}

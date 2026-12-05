import type { SupplierTerm } from "./mrp";

export type SourceRow = { sheet: string; row: number };

export type BomRevision = {
  sku: string;
  revision: string;
  effectiveFrom: string;
  effectiveThrough: string | null;
  batchOutput: number;
  outputUnit: string;
  yieldPercent: number;
  components: {
    id: string;
    quantity: number;
    unit: string;
    scrapPercent: number;
    source: SourceRow;
  }[];
};

export type ScheduleLine = {
  destination?: string;
  transitDays?: number;
  id: string;
  sku: string;
  revision: string;
  site: string;
  date: string;
  slot: string;
  quantity: number;
  unit: string;
  status: "firm" | "tentative";
  source: SourceRow;
};

export type CapacitySlot = {
  id: string;
  site: string;
  date: string;
  timeZone: string;
  unit: string;
  minBatch: number;
  capacity: number;
  status: "confirmed" | "tentative" | "unavailable";
  source: SourceRow;
};

export type ProductionPlan = { boms: BomRevision[]; schedule: ScheduleLine[]; slots: CapacitySlot[]; supplierTerms?: SupplierTerm[] };
export const productionPlanId = "production-plan";
export const bomKey = (sku: string, revision: string) => JSON.stringify([sku, revision]);

function matchesSlot(line: ScheduleLine, slot: CapacitySlot) {
  return line.site === slot.site && line.date === slot.date && line.unit === slot.unit;
}

export function analyzePlan(plan: ProductionPlan) {
  const bomByKey = new Map(plan.boms.map(bom => [bomKey(bom.sku, bom.revision), bom]));
  const slotsById = new Map(plan.slots.map(slot => [slot.id, slot]));
  const loads = new Map(plan.slots.map(slot => [slot.id, { firm: 0, tentative: 0 }]));
  for (const line of plan.schedule) {
    const slot = slotsById.get(line.slot);
    if (slot && matchesSlot(line, slot)) {
      // Input quantities have at most three decimals. Count integer thousandths for exact capacity comparisons.
      loads.get(slot.id)![line.status] += Math.round(line.quantity * 1000);
    }
  }

  const checks = plan.schedule.map(line => {
    const slot = slotsById.get(line.slot);
    const bom = bomByKey.get(bomKey(line.sku, line.revision));
    const issues: string[] = [];
    const warnings: string[] = [];
    if (!bom) issues.push("BOM revision missing");
    else if (bom.outputUnit !== line.unit) issues.push("BOM output unit differs from schedule unit");
    else if (line.date < bom.effectiveFrom || (bom.effectiveThrough && line.date > bom.effectiveThrough))
      issues.push("BOM revision is outside its effective dates");

    // Material demand can be calculated even when a co-packer slot is blocked.
    const gross = !issues.length && bom ? bom.components.map(component => ({
      component,
      quantity: component.quantity * line.quantity / bom.batchOutput /
        (bom.yieldPercent / 100) * (1 + component.scrapPercent / 100),
    })) : [];

    if (!slot) issues.push("Co-packer slot missing");
    else if (!matchesSlot(line, slot)) issues.push("Slot site, date or unit differs from schedule");
    else {
      const load = loads.get(slot.id)!;
      const limit = Math.round(slot.capacity * 1000);
      if (slot.status === "unavailable") issues.push("Co-packer slot unavailable");
      if (slot.status === "tentative") {
        if (line.status === "firm") issues.push("Firm production requires a confirmed slot");
        else warnings.push("Slot is tentative");
      }
      if (line.quantity < slot.minBatch) issues.push("Below minimum batch");
      if (Math.round(line.quantity * 1000) > limit) issues.push("Batch exceeds slot capacity");
      if (load.firm > limit) issues.push("Firm batches overbook the slot");
      else if (load.firm + load.tentative > limit) {
        if (line.status === "tentative") issues.push("Firm and tentative batches overbook the slot");
        else warnings.push("Tentative batches would overbook the slot");
      }
    }
    return {
      line, gross, issues, warnings,
      status: issues.length ? "Blocked" : line.status === "tentative" ? "Tentative" : "Ready",
    };
  });

  return {
    checks,
    capacity: plan.slots.map(slot => {
      const { firm, tentative } = loads.get(slot.id)!;
      return {
        slot,
        firm: firm / 1000,
        tentative: tentative / 1000,
        remaining: (Math.round(slot.capacity * 1000) - firm - tentative) / 1000,
      };
    }),
  };
}

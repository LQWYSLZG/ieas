import * as XLSX from "xlsx";
import { evaluateLots, type LotImport } from "../inventory-assistant/lots";
import type { Row } from "../inventory-assistant/workbook";
import { materialKey, planMaterials } from "./mrp";
import { analyzePlan, type ProductionPlan } from "./planning";

export type Recovery =
  | { kind: "baseline" }
  | { kind: "expedite"; receiptId: string; date: string }
  | { kind: "reschedule"; orderId: string; slotId: string };

export const engineVersion = "IEAS feasibility 2";
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;

function derive(plan: ProductionPlan, stock: LotImport, recovery: Recovery) {
  if (recovery.kind === "baseline") return { plan, stock, assumption: "No changes" };
  if (recovery.kind === "expedite") {
    const receipt = stock.receipts.find(row => row.id === recovery.receiptId);
    if (!receipt || receipt.status !== "confirmed" || receipt.expected < stock.snapshotDate)
      throw Error("Select a confirmed, non-overdue receipt.");
    if (!validDate(recovery.date) || recovery.date < stock.snapshotDate || recovery.date >= receipt.expected)
      throw Error("Enter an earlier arrival on or after the inventory snapshot.");
    return {
      plan,
      stock: { ...stock, receipts: stock.receipts.map(row => row === receipt ? { ...row, expected: recovery.date } : row) },
      assumption: `Receipt ${receipt.id} moved from ${receipt.expected} to ${recovery.date}. Supplier acceptance and QC release required.`,
    };
  }
  const order = plan.schedule.find(row => row.id === recovery.orderId);
  const slot = plan.slots.find(row => row.id === recovery.slotId);
  if (!order || order.status !== "firm" || !slot || slot.id === order.slot || slot.site !== order.site ||
      slot.unit !== order.unit || slot.status !== "confirmed" || slot.date < stock.snapshotDate)
    throw Error("Select a different confirmed slot at the same site and in the same unit.");
  return {
    stock,
    plan: { ...plan, schedule: plan.schedule.map(row => row === order ? { ...row, slot: slot.id, date: slot.date } : row) },
    assumption: `Order ${order.id} moved from ${order.slot} (${order.date}) to ${slot.id} (${slot.date}). Co-packer acceptance required.`,
  };
}

function assess(plan: ProductionPlan, stock: LotImport) {
  const net = planMaterials(plan, stock);
  const capacity = analyzePlan(plan).capacity;
  const netByOrder = new Map<string, typeof net.ledger>();
  for (const row of net.ledger) {
    let rows = netByOrder.get(row.order);
    if (!rows) netByOrder.set(row.order, rows = []);
    rows.push(row);
  }
  const exclusions = new Map(net.excluded.map(row => [row.order, row.reason]));
  const orders = plan.schedule.map(row => {
    const materials = netByOrder.get(row.id) ?? [];
    const exception = exclusions.get(row.id);
    const status = exception ? "Excluded"
      : materials.some(material => material.shortage > 0) ? "Material Shortage"
      : materials.some(material => material.fromReceipts > 0) ? "Receipt Dependent"
      : "Covered By Released Lots";
    return {
      "Order ID": row.id, "Finished SKU": row.sku, Revision: row.revision, Site: row.site,
      "Production Date": row.date, "Slot ID": row.slot, "Order Quantity": row.quantity, Unit: row.unit,
      Booking: row.status, Decision: status, Findings: exception ?? null,
      Source: `${row.source.sheet} · Row ${row.source.row}`,
    };
  });
  return { net, capacity, orders };
}

export function compareRecovery(plan: ProductionPlan, stock: LotImport, recovery: Recovery) {
  const scenario = derive(plan, stock, recovery);
  const baseline = assess(plan, stock);
  return { baseline, scenario: recovery.kind === "baseline" ? baseline : assess(scenario.plan, scenario.stock),
    assumption: scenario.assumption, recovery, stock };
}

export type FeasibilityResult = ReturnType<typeof compareRecovery>;

export function compareRequirements(result: FeasibilityResult): Row[] {
  const key = (row: FeasibilityResult["baseline"]["net"]["ledger"][number]) => JSON.stringify([row.order, row.component, row.site, row.unit]);
  const baseline = new Map(result.baseline.net.ledger.map(row => [key(row), row]));
  const scenario = new Map(result.scenario.net.ledger.map(row => [key(row), row]));
  return [...new Set([...baseline.keys(), ...scenario.keys()])].map(id => {
    const before = baseline.get(id), after = scenario.get(id);
    const row = before ?? after!;
    return {
      "Order ID": row.order, Component: row.component, Site: row.site, Unit: row.unit,
      "Baseline Date": before?.date ?? null, "Scenario Date": after?.date ?? null,
      "Baseline Gross": before?.gross ?? null, "Scenario Gross": after?.gross ?? null,
      "Baseline Receipt Supply": before?.fromReceipts ?? null, "Scenario Receipt Supply": after?.fromReceipts ?? null,
      "Baseline Shortage": before?.shortage ?? null, "Scenario Shortage": after?.shortage ?? null,
      "BOM Source": `${row.source.sheet} · Row ${row.source.row}`,
    };
  });
}

export function lotExceptions(result: FeasibilityResult): Row[] {
  const latestUse = new Map<string, string>();
  for (const rows of [result.baseline.net.ledger, result.scenario.net.ledger]) {
    for (const row of rows) {
      const key = materialKey(row.component, row.site, row.unit);
      if (row.date > (latestUse.get(key) ?? "")) latestUse.set(key, row.date);
    }
  }
  return evaluateLots(result.stock, result.stock.snapshotDate).flatMap(lot => {
    const date = latestUse.get(materialKey(lot.sku, lot.location, lot.unit));
    if (!date) return [];
    const reason = lot.reason === "Eligible" && lot.useBy && date > lot.useBy ? `Expired for use on ${date}` : lot.reason;
    return reason === "Eligible" ? [] : [{
      Lot: lot.id, Component: lot.sku, Site: lot.location, Unit: lot.unit, "On Hand": lot.onHand,
      Reserved: lot.reserved, "Use By": lot.useBy, Decision: reason, Source: `${lot.source.sheet} · Row ${lot.source.row}`,
    }];
  });
}

export const reportRules = [
  "Only firm orders with valid BOMs, confirmed slots and dates on or after the snapshot enter material netting.",
  "Match material, site and unit exactly. Round up per order to 0.001 units. Apply earliest-expiry-first to released, unreserved stock, with explicitly non-expiring lots last. Other sites and units are excluded without transfer or conversion.",
  "Confirmed receipts due by use date are projected supply subject to actual receipt and QC release.",
  "An excluded order has no comparable shortage quantity. Purchase suggestions require a separate review.",
  "Confirm supplier and co-packer commitments, actual lot eligibility and approval before execution.",
];

export function feasibilityWorkbook(result: FeasibilityResult, sources: {
  production: string; productionVersion: number; inventory: string; inventoryVersion: number;
}, cost: { amount: number; currency: string } | null): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  function add(name: string, rows: Row[]) {
    XLSX.utils.book_append_sheet(workbook, rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([["No rows"]]), name);
  }
  add("Run Basis", [
    { Field: "Engine", Value: engineVersion },
    { Field: "Production Workbook", Value: sources.production },
    { Field: "Production Version", Value: sources.productionVersion },
    { Field: "Inventory Workbook", Value: sources.inventory },
    { Field: "Inventory Version", Value: sources.inventoryVersion },
    { Field: "Inventory Snapshot", Value: result.stock.snapshotDate },
    { Field: "Scenario Assumption", Value: result.assumption },
    { Field: "Recovery Cost", Value: cost?.amount ?? "Unpriced" },
    { Field: "Cost Currency", Value: cost?.currency ?? null },
    { Field: "Cost Basis", Value: cost ? "User-entered incremental recovery estimate" : "No supplier quote supplied" },
    ...reportRules.map(rule => ({ Field: "Planning Rule", Value: rule })),
  ]);
  add("Material Comparison", compareRequirements(result));
  add("Lot Exceptions", lotExceptions(result));
  for (const [label, assessment] of [["Baseline", result.baseline], ["Scenario", result.scenario]] as const) {
    add(`${label} Orders`, assessment.orders);
    add(`${label} Capacity`, assessment.capacity.map(({ slot, firm, tentative, remaining }) => ({
      Slot: slot.id, Site: slot.site, Date: slot.date, "Time Zone": slot.timeZone, Status: slot.status,
      Unit: slot.unit, Capacity: slot.capacity, Firm: firm, Tentative: tentative, Remaining: remaining,
      Source: `${slot.source.sheet} · Row ${slot.source.row}`,
    })));
    add(`${label} Allocations`, assessment.net.ledger.flatMap(row => row.allocations.map(({ supply, kind, quantity }) => ({
      "Order ID": row.order, "Use Date": row.date, Component: row.component, Site: row.site, Unit: row.unit,
      "Supply ID": supply.id, "Supply Type": kind, "Expiry or Arrival": supply.date === "9999-12-31" ? "Non-expiring" : supply.date,
      Quantity: quantity, Source: `${supply.source.sheet} · Row ${supply.source.row}`,
    }))));
    add(`${label} Purchases`, assessment.net.purchases.map(row => ({
      Component: row.requirement.component, Site: row.requirement.site, Unit: row.requirement.unit,
      "Need Date": row.requirement.date, Shortage: row.quantity, Supplier: row.term?.supplier ?? null,
      "Latest Order Date": row.orderBy, "Pack-Rounded Need": row.candidate,
      "Suggested Quantity": row.findings.length ? null : row.candidate,
      Decision: row.findings.join("; ") || "Review Suggestion",
      Source: row.term ? `${row.term.source.sheet} · Row ${row.term.source.row}` : null,
    })));
  }
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" });
}

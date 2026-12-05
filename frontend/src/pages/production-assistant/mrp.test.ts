import { describe, expect, it } from "vitest";
import { lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { planMaterials } from "./mrp";
import { productionWorkbook, readProductionWorkbook } from "./workbook";

const demoPlan = () => readProductionWorkbook(productionWorkbook(true));
const demoLots = () => readLotWorkbook(lotTemplate(true), "demo.xlsx");
const source = { sheet: "Receipts", row: 2 };

describe("time-phased material requirements", () => {
  it("nets the published example, retains provenance and blocks infeasible purchase quantities", () => {
    const result = planMaterials(demoPlan(), demoLots());
    expect(result.excluded.map(order => order.order)).toEqual(["PLAN-3"]);
    const tea = result.ledger.filter(row => row.component === "TEA");
    expect(tea.map(row => [row.gross, row.fromLots, row.fromReceipts, row.shortage])).toEqual([[10, 10, 0, 0], [8, 2, 3, 3]]);
    expect(tea[0].allocations.map(row => [row.supply.id, row.quantity])).toEqual([["TEA-EARLY", 6], ["TEA-LATER", 4]]);
    expect(tea[1].allocations[1].supply.source).toEqual(source);
    expect(result.purchases.find(row => row.requirement.component === "TEA")).toMatchObject({
      quantity: 3, candidate: 6, orderBy: "2026-12-04", findings: [],
    });
    expect(result.purchases.find(row => row.requirement.component === "BOTTLE")).toMatchObject({
      quantity: 20, candidate: 24, findings: ["Exceeds supplier delivery capacity"],
    });
  });

  it("uses earlier supply once, skips expired and wrong-site/unit lots, and never backfills a missed date", () => {
    const plan = demoPlan();
    plan.schedule = plan.schedule.slice(0, 2);
    plan.schedule[1].date = "2026-12-08";
    plan.schedule[1].slot = "SECOND";
    plan.slots.push({ ...plan.slots[0], date: "2026-12-08", id: "SECOND" });
    const inventory = demoLots();
    inventory.lots = [
      { ...inventory.lots[0], onHand: 4, reserved: 0 },
      { ...inventory.lots[1], onHand: 1 },
      { ...inventory.lots[0], id: "expired", onHand: 100, reserved: 0, useBy: "2026-12-06" },
      { ...inventory.lots[1], id: "not-dated", onHand: 100, useBy: null },
      { ...inventory.lots[1], id: "wrong-site", location: "OTHER", onHand: 100 },
      { ...inventory.lots[1], id: "wrong-unit", unit: "LB", onHand: 100 },
    ];
    inventory.receipts = [
      { ...inventory.receipts[0], id: "overdue", expected: "2026-11-30", quantity: 100 },
      { ...inventory.receipts[0], id: "tentative", status: "tentative", quantity: 100 },
      { ...inventory.receipts[1], quantity: 2 },
      { ...inventory.receipts[1], id: "second-arrival", quantity: 3 },
    ];
    const before = structuredClone(inventory);
    const result = planMaterials(plan, inventory);
    const tea = result.ledger.filter(row => row.component === "TEA");
    expect(tea.map(row => [row.gross, row.fromLots, row.fromReceipts, row.shortage])).toEqual([[10, 5, 0, 5], [8, 0, 5, 3]]);
    for (const row of result.ledger) {
      expect(row.fromLots + row.fromReceipts + row.shortage).toBeCloseTo(row.gross);
      expect(row.allocations.reduce((sum, line) => sum + line.quantity, 0)).toBeCloseTo(row.fromLots + row.fromReceipts);
    }
    expect(inventory).toEqual(before);
  });

  it("excludes pre-snapshot and blocked orders and creates no demand or suggestions when nothing qualifies", () => {
    const plan = demoPlan();
    const inventory = demoLots();
    inventory.snapshotDate = "2026-12-08";
    plan.schedule[1].revision = "MISSING";
    const result = planMaterials(plan, inventory);
    expect(result.ledger).toEqual([]);
    expect(result.purchases).toEqual([]);
    expect(result.excluded.map(entry => entry.reason)).toEqual([
      "Production date precedes the inventory snapshot", "BOM revision missing", "Tentative order",
    ]);
  });

  it("flags lead time and missing terms and supports exact decimal receipts without a false shortage", () => {
    const plan = demoPlan();
    const inventory = demoLots();
    plan.supplierTerms![0].leadDays = 7;
    inventory.lots = inventory.lots.filter(lot => lot.sku !== "LEMON-FLAVOR");
    inventory.receipts.push(...[0.1, 4.3].map((quantity, index) => ({
      ...inventory.receipts[0], sku: "LEMON-FLAVOR", id: `fraction-${index}`, quantity,
    })));
    const result = planMaterials(plan, inventory);
    expect(result.ledger.find(row => row.component === "LEMON-FLAVOR")).toMatchObject({ fromReceipts: 4.4, shortage: 0 });
    expect(result.purchases.find(row => row.requirement.component === "TEA")?.findings).toEqual(["Order deadline precedes the inventory snapshot"]);
    plan.supplierTerms = [];
    expect(planMaterials(plan, inventory).purchases.every(row =>
      row.findings[0] === "Supplier terms missing" && row.candidate === null)).toBe(true);
  });
});

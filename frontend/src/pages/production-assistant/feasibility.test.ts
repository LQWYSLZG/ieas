import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { compareRecovery, compareRequirements, feasibilityWorkbook, lotExceptions } from "./feasibility";
import { productionWorkbook, readProductionWorkbook } from "./workbook";

const demo = () => ({
  plan: readProductionWorkbook(productionWorkbook(true)),
  stock: readLotWorkbook(lotTemplate(true), "lots.xlsx"),
});
const tea = (result: ReturnType<typeof compareRecovery>) => compareRequirements(result)
  .find(row => row["Order ID"] === "PLAN-2" && row.Component === "TEA");

describe("feasibility recovery", () => {
  it("reproduces baseline and identifies both a QC hold and a lot expired at use", () => {
    const { plan, stock } = demo();
    const result = compareRecovery(plan, stock, { kind: "baseline" });
    expect(result.scenario).toEqual(result.baseline);
    expect(tea(result)).toMatchObject({ "Baseline Shortage": 3, "Scenario Shortage": 3 });
    expect(lotExceptions(result)).toEqual(expect.arrayContaining([
      expect.objectContaining({ Lot: "TEA-HOLD", Decision: "QC: hold" }),
      expect.objectContaining({ Lot: "TEA-EXPIRED", Decision: "Expired for use on 2026-12-07" }),
    ]));
  });

  it("expedites only the selected confirmed receipt and preserves other shortages and the source", () => {
    const { plan, stock } = demo();
    const result = compareRecovery(plan, stock, { kind: "expedite", receiptId: "TEA-PO-2", date: "2026-12-07" });
    expect(tea(result)).toMatchObject({ "Baseline Shortage": 3, "Scenario Shortage": 0, "Scenario Receipt Supply": 6 });
    expect(compareRequirements(result).filter(row => row.Component === "BOTTLE" && row["Scenario Shortage"] === 20)).toHaveLength(1);
    expect(stock.receipts[1].expected).toBe("2026-12-08");
    stock.receipts[1].status = "tentative";
    expect(() => compareRecovery(plan, stock, { kind: "expedite", receiptId: "TEA-PO-2", date: "2026-12-07" })).toThrow("confirmed");
  });

  it("rechecks capacity and lot timing after a move without treating exclusion as zero shortage", () => {
    const { plan, stock } = demo();
    const move = { kind: "reschedule", orderId: "PLAN-2", slotId: "DEMO-08" } as const;
    const result = compareRecovery(plan, stock, move);
    expect(tea(result)).toMatchObject({ "Scenario Date": "2026-12-08", "Scenario Shortage": 0 });
    expect(plan.schedule[1].date).toBe("2026-12-07");
    plan.slots[1].capacity = 199;
    const blocked = compareRecovery(plan, stock, move);
    expect(tea(blocked)).toMatchObject({ "Scenario Shortage": null });
    expect(blocked.scenario.orders[1]).toMatchObject({ Decision: "Excluded", Findings: expect.stringContaining("capacity") });
  });

  it("covers both demo shortages after moving the batch, conditional on confirmed receipts", () => {
    const { plan, stock } = demo();
    const result = compareRecovery(plan, stock, { kind: "reschedule", orderId: "PLAN-2", slotId: "DEMO-08" });
    const rows = compareRequirements(result).filter(row => row["Order ID"] === "PLAN-2");
    expect(rows.find(row => row.Component === "TEA")?.["Baseline Shortage"]).toBe(3);
    expect(rows.find(row => row.Component === "BOTTLE")?.["Baseline Shortage"]).toBe(20);
    expect(rows.every(row => row["Scenario Shortage"] === 0)).toBe(true);
    expect(result.scenario.orders[1].Decision).toBe("Receipt Dependent");
    expect(result.baseline.orders[1].Decision).toBe("Material Shortage");
  });

  it("round-trips a workbook with versioned inputs, prices and source rows", () => {
    const { plan, stock } = demo();
    const result = compareRecovery(plan, stock, { kind: "expedite", receiptId: "TEA-PO-2", date: "2026-12-07" });
    const workbook = XLSX.read(feasibilityWorkbook(result, {
      production: "plan.xlsx", productionVersion: 12, inventory: "lots.xlsx", inventoryVersion: 13,
    }, { amount: 18.25, currency: "USD" }), { type: "array" });
    expect(workbook.SheetNames).toHaveLength(11);
    expect(XLSX.utils.sheet_to_json(workbook.Sheets["Run Basis"])).toEqual(expect.arrayContaining([
      { Field: "Inventory Version", Value: 13 }, { Field: "Recovery Cost", Value: 18.25 }, { Field: "Cost Currency", Value: "USD" },
    ]));
    expect(XLSX.utils.sheet_to_json(workbook.Sheets["Scenario Allocations"])).toEqual(expect.arrayContaining([
      expect.objectContaining({ "Supply ID": "TEA-PO-2", Quantity: 3, Source: "Receipts · Row 3" }),
    ]));
  });
});

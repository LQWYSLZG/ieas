import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateLots, readLotWorkbook } from "../inventory-assistant/lots";
import { compareRecovery } from "./feasibility";
import { analyzePlan } from "./planning";
import { readProductionWorkbook } from "./workbook";

const file = (name) => new Uint8Array(readFileSync("public/examples/matcha/" + name)).buffer;
const plan = readProductionWorkbook(file("Matcha_Soda_Production_Plan.xlsx"));
const inventoryName = "Matcha_Soda_Lots_and_Receipts.xlsx";
const lots = readLotWorkbook(file(inventoryName), inventoryName);

describe("bundled matcha planning example", () => {
  it("distinguishes a valid slot from materials on hand, including the exact use-by boundary", () => {
    const earlyLot = (day) => evaluateLots(lots, day).find(row => row.id === "MT-NC-EARLY");
    expect(earlyLot("2026-11-25")?.available).toBe(4);
    expect(earlyLot("2026-11-26")?.available).toBe(0);
    expect(analyzePlan(plan).checks.find(row => row.line.id === "MO-102")?.issues).toEqual([]);
    const baseline = compareRecovery(plan, lots, { kind: "baseline" }).baseline;
    expect(baseline.net.ledger.find(row => row.order === "MO-102" && row.component === "MATCHA-POWDER"))
      .toMatchObject({ gross: 6, fromLots: 2, fromReceipts: 1, shortage: 3 });
  });

  it("closes the matcha gap under either recovery and keeps the unrelated lavender shortage", () => {
    const options = [
      { kind: "expedite", receiptId: "PO-MATCHA-LATE", date: "2026-11-27" },
      { kind: "reschedule", orderId: "MO-102", slotId: "NC-1130" },
    ];
    for (const option of options) {
      const scenario = compareRecovery(plan, lots, option).scenario;
      expect(scenario.orders.find(row => row["Order ID"] === "MO-102")?.Decision).toBe("Receipt Dependent");
      expect(scenario.net.ledger.filter(row => row.shortage > 0)).toMatchObject([
        { order: "MO-105", component: "LAVENDER-EXTRACT", shortage: 0.5 },
      ]);
    }
  });
});

import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { analyzePlan } from "./planning";
import { productionWorkbook, readProductionWorkbook } from "./workbook";

const demoPlan = () => readProductionWorkbook(productionWorkbook(true));

function editExample(edit: (book: XLSX.WorkBook) => void) {
  const book = XLSX.read(productionWorkbook(true), { type: "array" });
  edit(book);
  return XLSX.write(book, { bookType: "xlsx", type: "array" });
}

describe("production planning", () => {
  it("explodes three synthetic flavors, including packaging, yield and component scrap", () => {
    const result = analyzePlan(demoPlan());
    const amounts = result.checks.map(check => check.gross.map(({ component, quantity }) =>
      [component.id, component.unit, quantity]));
    expect(amounts).toEqual([
      [["TEA", "KG", 10], ["ORIGINAL-FLAVOR", "KG", 5], ["BOTTLE", "EA", 250]],
      [["TEA", "KG", 8], ["LEMON-FLAVOR", "KG", 4.4], ["BOTTLE", "EA", 200]],
      [["TEA", "KG", 8], ["PEACH-FLAVOR", "KG", 4], ["BOTTLE", "EA", 200]],
    ]);
    expect(result.checks.map(check => check.status)).toEqual(["Ready", "Ready", "Blocked"]);
    expect(result.checks[0].warnings).toContain("Tentative batches would overbook the slot");
    expect(result.capacity[0]).toMatchObject({ firm: 400, tentative: 200, remaining: -50 });
  });

  it("resolves an explicit revision and enforces inclusive effective dates and output units", () => {
    const plan = demoPlan();
    const first = plan.boms[0];
    plan.boms.push({ ...first, revision: "R2", effectiveFrom: "2026-12-07", effectiveThrough: "2026-12-07", yieldPercent: 100 });
    plan.schedule[0].revision = "R2";
    expect(analyzePlan(plan).checks[0].gross[0].quantity).toBe(8);
    plan.schedule[0].date = "2026-12-08";
    expect(analyzePlan(plan).checks[0]).toMatchObject({ gross: [], status: "Blocked" });
    plan.schedule[0].date = "2026-12-07";
    plan.schedule[0].unit = "CASE";
    expect(analyzePlan(plan).checks[0].issues).toContain("BOM output unit differs from schedule unit");
    plan.schedule[0].revision = "R3";
    expect(analyzePlan(plan).checks[0].issues).toContain("BOM revision missing");
  });

  it("excludes mismatched bookings and detects minimum batch and unconfirmed slots", () => {
    const plan = demoPlan();
    plan.schedule[0].site = "OTHER-SITE";
    plan.schedule[1].quantity = 90;
    plan.slots[0].status = "tentative";
    const result = analyzePlan(plan);
    expect(result.capacity[0]).toMatchObject({ firm: 90, tentative: 200 });
    expect(result.checks.map(check => check.status)).toEqual(["Blocked", "Blocked", "Tentative"]);
    expect(result.checks[0].issues).toContain("Slot site, date or unit differs from schedule");
    expect(result.checks[1].issues).toEqual(["Firm production requires a confirmed slot", "Below minimum batch"]);
    plan.slots[0].status = "unavailable";
    expect(analyzePlan(plan).checks[2].issues).toContain("Co-packer slot unavailable");
  });

  it("compares decimal capacity exactly and blocks competing firm bookings", () => {
    const plan = demoPlan();
    plan.slots[0].capacity = 0.3;
    plan.slots[0].minBatch = 0;
    plan.schedule = plan.schedule.slice(0, 2);
    plan.schedule[0].quantity = 0.1;
    plan.schedule[1].quantity = 0.2;
    expect(analyzePlan(plan).capacity[0].remaining).toBe(0);
    expect(analyzePlan(plan).checks.map(check => check.status)).toEqual(["Ready", "Ready"]);
    plan.schedule[1].quantity = 0.201;
    expect(analyzePlan(plan).checks[0].issues).toContain("Firm batches overbook the slot");
  });

  it("rejects invalid dates, duplicate order IDs, and overlapping daily capacity pools with source locations", () => {
    expect(() => readProductionWorkbook(editExample(book => {
      book.Sheets.MPS.E2 = { t: "s", v: "2026-02-30" };
    }))).toThrow("MPS, row 2: Production Date");
    expect(() => readProductionWorkbook(editExample(book => {
      book.Sheets.MPS.A3 = { t: "s", v: "PLAN-1" };
    }))).toThrow("MPS, row 3: Duplicate order ID");
    expect(() => readProductionWorkbook(editExample(book => {
      XLSX.utils.sheet_add_aoa(book.Sheets["Co-Packer Slots"],
        [["OTHER", "DEMO-PACKER", "2026-12-07", "America/New_York", "EA", 100, 550, "Confirmed"]],
        { origin: "A3" });
    }))).toThrow("Co-Packer Slots, row 3: Use one aggregate slot per site and local date");
  });
});

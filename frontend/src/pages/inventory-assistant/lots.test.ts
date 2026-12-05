import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { evaluateLots, lotTemplate, readLotWorkbook } from "./lots";

const header = "Snapshot Date,SKU,Location,Lot ID,Unit,On Hand,Reserved,Use By,QC Status";
const valid = "2026-11-17,MATCHA,MAIN,L1,kg,10,3,2026-11-20,Released";
const csv = (rows: string[]) => readLotWorkbook(new TextEncoder().encode([header, ...rows].join("\n")).buffer, "lots.csv");

describe("lot eligibility and receipts", () => {
  it("sorts eligible lots by expiry, respects reservations and excludes held or undated lots", () => {
    const data = csv([
      valid,
      "2026-11-17,MATCHA,MAIN,L2,kg,4,0,2026-11-19,Released",
      "2026-11-17,MATCHA,MAIN,L3,kg,20,0,2026-11-30,Hold",
      "2026-11-17,MATCHA,MAIN,L4,kg,2,0,,Released",
      "2026-11-17,MATCHA,MAIN,L5,kg,2,0,2026-11-30,",
    ]);
    expect(evaluateLots(data, "2026-11-19").map(lot => [lot.id, lot.available, lot.reason])).toEqual([
      ["L2", 4, "Eligible"], ["L1", 7, "Eligible"], ["L3", 0, "QC: hold"],
      ["L5", 0, "QC: unknown"], ["L4", 0, "Use-by date missing"],
    ]);
    expect(evaluateLots(data, "2026-11-21").find(lot => lot.id === "L1")?.reason).toBe("Expired");
    expect(evaluateLots(data, "2026-11-16")).toEqual([]);
  });

  it("preserves distinct units and source rows without adding receipts to physical stock", () => {
    const template = XLSX.read(lotTemplate(), { type: "array" });
    XLSX.utils.sheet_add_aoa(template.Sheets.Lots, [
      valid.split(","),
      "2026-11-17,MATCHA,MAIN,L2,g,100,0,2026-11-19,Released".split(","),
    ], { origin: "A2" });
    XLSX.utils.sheet_add_aoa(template.Sheets.Receipts, [
      ["PO-1-A", "MATCHA", "MAIN", "kg", 15, "2026-11-18", "Confirmed"],
      ["PO-1-B", "MATCHA", "MAIN", "kg", 12, "2026-11-21", "Tentative"],
    ], { origin: "A2" });
    const data = readLotWorkbook(XLSX.write(template, { type: "array", bookType: "xlsx" }), "lots.xlsx");
    expect(evaluateLots(data, "2026-11-19").map(lot => [lot.unit, lot.available])).toEqual([["G", 100], ["KG", 7]]);
    expect(data.receipts.map(receipt => [receipt.quantity, receipt.status, receipt.source.row])).toEqual([
      [15, "confirmed", 2], [12, "tentative", 3],
    ]);
  });

  it("rejects impossible dates, excess reservations, mixed snapshots, and duplicate lot identity", () => {
    expect(() => csv([valid.replace("2026-11-20", "2026-02-30")])).toThrow(/Use By/);
    expect(() => csv([valid.replace(",10,3,", ",10,11,")])).toThrow(/exceeds/);
    expect(() => csv([valid, valid])).toThrow(/Duplicate/);
    expect(() => csv([valid, valid.replace("2026-11-17", "2026-11-18").replace(",L1,", ",L2,")])).toThrow(/same Snapshot Date/);
  });
});

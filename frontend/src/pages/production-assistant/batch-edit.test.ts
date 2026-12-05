import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { productionWorkbook, readProductionWorkbook } from "./workbook";
import { reviseSchedule } from "./batch-edit";

describe("working schedule revisions", () => {
  it("reopens the revised workbook and keeps the original order and its source unchanged", () => {
    const bytes = productionWorkbook(true);
    const original = readProductionWorkbook(bytes);
    const batch = { ...original.schedule[0], id: "NEW", date: "2026-12-08", slot: "DEMO-08", quantity: 100 };
    const added = reviseSchedule(bytes, batch);
    expect(readProductionWorkbook(added.bytes).schedule[3]).toMatchObject({ id: "NEW", quantity: 100, source: { sheet:"MPS", row:5 } });
    const updated = reviseSchedule(added.bytes, { ...batch, quantity: 350 }, "NEW");
    expect(updated.plan.schedule).toHaveLength(4);
    expect(updated.plan.schedule[3].quantity).toBe(350);
    expect(readProductionWorkbook(bytes)).toEqual(original);
    expect(() => reviseSchedule(updated.bytes, batch)).toThrow(/already exists/);
    expect(() => reviseSchedule(updated.bytes, { ...batch, quantity: 750 }, "NEW")).toThrow(/capacity|overbook/);
  });

  it("starts the first batch with an imported recipe and booked slot", () => {
    const input = productionWorkbook(true);
    const line = readProductionWorkbook(input).schedule[0];
    const book = XLSX.read(input);
    book.Sheets.MPS["!ref"] = "A1:I1";
    const empty = XLSX.write(book,{ type: "array",bookType: "xlsx" });
    expect(readProductionWorkbook(empty).schedule).toHaveLength(0);
    expect(reviseSchedule(empty, line).plan.schedule).toHaveLength(1);
  });
});

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import fc from "fast-check";
import FeasibilityStudio from "./FeasibilityStudio";
import { planMaterials } from "./mrp";
import { productionPlanId } from "./planning";
import { productionWorkbook, readProductionWorkbook } from "./workbook";
import { lotImportId, lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { workspace } from "../../platform/workspace/store";

const plan = () => readProductionWorkbook(productionWorkbook(true));
const lots = () => readLotWorkbook(lotTemplate(true), "lots.xlsx");
afterEach(() => { cleanup(); workspace.clear(); });

describe("Stage 6 release safeguards", () => {
  it("requires an explicit lot version and withdraws exports when its source changes or is removed", () => {
    const production = { ...plan(), sourceFiles: [new File(["p"], "plan.xlsx")] };
    const stock = { ...lots(), sourceFiles: [new File(["s"], "lots.xlsx")] };
    workspace.publish(productionPlanId, "production", "Plan", production);
    workspace.publish(lotImportId, "inventory-lots", "Lots", stock);
    const entry = workspace.list().find(row => row.id === productionPlanId)!;
    render(<MemoryRouter><FeasibilityStudio plan={{ data: production, version: entry.version }} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Run Feasibility" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Inventory Snapshot"), { target: { value: JSON.stringify([lotImportId, workspace.list()[1].version]) } });
    fireEvent.click(screen.getByRole("button", { name: "Run Feasibility" }));
    expect(screen.getByRole("link", { name: "Export Feasibility Report" })).toBeInTheDocument();
    act(() => workspace.publish(lotImportId, "inventory-lots", "Replacement", stock));
    expect(screen.queryByRole("link", { name: "Export Feasibility Report" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("changed or was removed");
    fireEvent.change(screen.getByLabelText("Inventory Snapshot"), { target: { value: JSON.stringify([lotImportId, workspace.list()[1].version]) } });
    fireEvent.click(screen.getByRole("button", { name: "Run Feasibility" }));
    act(() => workspace.remove(lotImportId));
    expect(screen.queryByRole("button", { name: "Run Feasibility" })).not.toBeInTheDocument();
  });

  it("conserves decimal stock and reservations under generated demands without modifying inputs", () => {
    fc.assert(fc.property(
      fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 0, maxLength: 25 }),
      fc.integer({ min: 0, max: 5000 }),
      (demands, available) => {
        const model = plan(), stock = lots();
        model.boms = [{ ...model.boms[0], batchOutput: 1, yieldPercent: 100,
          components: [{ ...model.boms[0].components[0], quantity: 1, scrapPercent: 0 }] }];
        model.schedule = demands.map((demand, i) => ({
          ...model.schedule[0], id: String(i).padStart(3, "0"), quantity: demand / 1000,
        }));
        model.slots[0].minBatch = 0;
        model.slots[0].capacity = 1000000;
        stock.lots = [{ ...stock.lots[0], onHand: (available + 50) / 1000, reserved: 0.05 }];
        stock.receipts = [];
        const input = JSON.stringify([model, stock]);
        const result = planMaterials(model, stock);
        const consumed = result.ledger.reduce((sum, row) => sum + Math.round(row.fromLots * 1000), 0);
        expect(consumed).toBe(Math.min(available, demands.reduce((sum, demand) => sum + demand, 0)));
        for (const row of result.ledger) expect(Math.round((row.fromLots + row.fromReceipts + row.shortage) * 1000)).toBe(Math.round(row.gross * 1000));
        expect(JSON.stringify([model, stock])).toBe(input);
        expect(planMaterials(model, stock)).toEqual(result);
      },
    ), { numRuns: 100 });
  });

  it("rejects sparse wide sheets and cached formula cells before trusting values", () => {
    const production = XLSX.read(productionWorkbook(true), { type: "array" });
    production.Sheets.BOM.E2 = { t: "n", v: 100, f: "50+50" };
    expect(() => readProductionWorkbook(XLSX.write(production, { type: "array", bookType: "xlsx" }))).toThrow("replace formulas");
    const inventory = XLSX.read(lotTemplate(true), { type: "array" });
    inventory.Sheets.Lots.F2 = { t: "n", v: 8, f: "4+4" };
    expect(() => readLotWorkbook(XLSX.write(inventory, { type: "array", bookType: "xlsx" }), "lots.xlsx")).toThrow("replace formulas");
    delete inventory.Sheets.Lots.F2.f;
    inventory.Sheets.Lots["!ref"] = "A1:XFD10";
    expect(() => readLotWorkbook(XLSX.write(inventory, { type: "array", bookType: "xlsx" }), "lots.xlsx")).toThrow("64 columns");
  });

  it("blocks purchase totals that exceed exact supported precision", () => {
    const model = plan(), stock = lots();
    model.boms = [{ ...model.boms[0], batchOutput: 1, yieldPercent: 100,
      components: [{ ...model.boms[0].components[0], quantity: 1e6, scrapPercent: 0 }] }];
    model.slots[0].capacity = 1e9;
    model.schedule = Array.from({ length: 1000 }, (_, i) => ({ ...model.schedule[0], id: String(i), quantity: 1e6 }));
    stock.lots = []; stock.receipts = [];
    const purchase = planMaterials(model, stock).purchases[0];
    expect(purchase.quantity).toBeNull();
    expect(purchase.candidate).toBeNull();
    expect(purchase.findings).toContain("Aggregate requirement exceeds supported precision");
  });
});

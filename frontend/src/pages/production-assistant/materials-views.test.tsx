import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as XLSX from "xlsx";
import {MemoryRouter} from "react-router-dom";
import BomLibrary from "./BomLibrary";
import { LotView } from "./MaterialsLots";
import { lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { productionWorkbook, readProductionWorkbook } from "./workbook";

afterEach(cleanup);
function editBom(edit: (rows: unknown[][]) => void) {
  const book = XLSX.read(productionWorkbook(true));
  const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.BOM, { header: 1 });
  edit(rows);
  book.Sheets.BOM = XLSX.utils.aoa_to_sheet(rows);
  return XLSX.write(book, {type: "array", bookType: "xlsx"});
}
describe("production material workspaces", () => {
  it("blocks nested links and hierarchy markers but permits explicitly stocked supply and direct components", () => {
    const linked = (rows: unknown[][]) => { rows[1][7] = "LEMON"; };
    expect(() => readProductionWorkbook(editBom(linked))).toThrow(/BOM, row 2: LEMON also has a BOM/);
    expect(() => readProductionWorkbook(editBom(rows => {
      linked(rows); rows[0].push("Component Supply"); rows[1].push("Stocked");
    }))).not.toThrow();
    expect(() => readProductionWorkbook(editBom(rows => {
      rows[0].push("BOM Level"); rows[1].push(2);
    }))).toThrow(/hierarchy/);
    expect(() => readProductionWorkbook(editBom(rows => {
      rows[0].push("Level"); rows[1].push(0); rows[2].push(1);
    }))).toThrow(/hierarchy/);
    expect(() => readProductionWorkbook(editBom(rows => {
      rows[0].push("BOM Level", "Parent SKU"); rows[1].push(1, rows[1][0]);
    }))).not.toThrow();
    expect(() => readProductionWorkbook(editBom(rows => {
      rows[0].push("Parent SKU"); rows[1].push("BULK");
    }))).toThrow(/Nested BOM parent/);
  });
  it("shows the selected product and revision's component quantities", () => {
    const plan = readProductionWorkbook(productionWorkbook(true));
    plan.boms.push({...plan.boms[0], revision:"R2", effectiveFrom:"2027-01-01", effectiveThrough:null,
      components:[{...plan.boms[0].components[0], quantity:3.4}]});
    render(<MemoryRouter><BomLibrary plan={plan} /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Finished SKU"), {target:{value:"ORIGINAL"}});
    expect(screen.getByLabelText("BOM Revision")).toHaveValue("R2");
    expect(within(screen.getByRole("list")).getByText("3.4 KG")).toBeVisible();
    fireEvent.click(screen.getByText("Compare BOM Revisions"));
    fireEvent.change(screen.getByLabelText("Compare R2 With"), {target:{value:"R1"}});
    expect(screen.getByText("Changed")).toBeVisible();
    expect(screen.getAllByRole("cell", {name:"Removed"})).toHaveLength(plan.boms[0].components.length - 1);
    fireEvent.click(screen.getByRole("button",{name:"Close"}));
    fireEvent.change(screen.getByLabelText("BOM Revision"), {target:{value:"R1"}});
    expect(within(screen.getByRole("list")).getByText("4 KG")).toBeVisible();
  });
  it("drops released stock after its use-by date and separates stock and receipts", () => {
    const data = readLotWorkbook(lotTemplate(true), "stock.xlsx");
    render(<LotView data={data} source="stock.xlsx" />);
    fireEvent.change(screen.getByLabelText("Material · Site · Unit"),{target:{value:JSON.stringify(["TEA","DEMO-PACKER","KG"])}});
    fireEvent.change(screen.getByLabelText("Planned Use Date"), {target:{value:"2026-12-07"}});
    const eligible = screen.getByText("Eligible", {selector:"dt"}).nextElementSibling;
    expect(eligible).toHaveTextContent("12 KG");
    fireEvent.change(screen.getByLabelText("Planned Use Date"), {target:{value:"2026-12-08"}});
    expect(eligible).toHaveTextContent("6 KG");
    fireEvent.click(screen.getByRole("button",{name:"Expected Receipts"}));
    expect(within(screen.getByRole("dialog")).getByRole("region", {name:"Expected Receipts table"})).toBeVisible();
  });
});

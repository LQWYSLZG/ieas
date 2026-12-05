import { orderLink } from "./order-focus";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { workspace } from "../../platform/workspace/store";
import { lotImportId, lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { productionPlanId } from "./planning";
import { productionWorkbook, readProductionWorkbook } from "./workbook";
import MaterialRequirements from "./MaterialRequirements";
import FeasibilityStudio from "./FeasibilityStudio";

afterEach(() => { cleanup(); workspace.clear(); });

function show(view: "mrp" | "feasibility") {
  const data = { ...readProductionWorkbook(productionWorkbook(true)), sourceFiles: [new File([""], "plan.xlsx")] };
  const stock = { ...readLotWorkbook(lotTemplate(true), "lots.xlsx"), sourceFiles: [new File([""], "lots.xlsx")] };
  workspace.publish(productionPlanId, "production", "Plan", data);
  workspace.publish(lotImportId, "inventory-lots", "Lots", stock);
  const [plan, lots] = workspace.list();
  render(<MemoryRouter initialEntries={["/production-assistant" + orderLink(view, "PLAN-2")]}>
    {view === "mrp" ? <MaterialRequirements plan={data} /> : <FeasibilityStudio plan={{ data, version: plan.version }} />}
  </MemoryRouter>);
  fireEvent.change(screen.getByLabelText("Inventory Snapshot"), { target: { value: JSON.stringify([lots.id, lots.version]) } });
}

it("nets the whole plan before showing shortages and recovery links for the selected order", () => {
  show("mrp");
  expect(screen.getByLabelText("Production Order")).toHaveValue("PLAN-2");
  fireEvent.click(screen.getByRole("button", {name:"TEA"}));
  const card = screen.getByRole("dialog", {name:"TEA · PLAN-2"});
  expect(card).toHaveTextContent("3 KG short");
  expect(card).toHaveTextContent("Released 2 KG");
  expect(within(card).getByRole("link", {name: "Compare Recovery"})).toHaveAttribute("href", "/production-assistant" + orderLink("feasibility", "PLAN-2"));
});

it("shows actual coverage recovery and outstanding gaps for an expedited receipt", () => {
  show("feasibility");
  fireEvent.change(screen.getByLabelText("Recovery Option"), { target: { value: "expedite" } });
  fireEvent.change(screen.getByLabelText("Confirmed Receipt"), { target: { value: "TEA-PO-2" } });
  fireEvent.input(screen.getByLabelText("Proposed Arrival"), { target: { value: "2026-12-07" } });
  fireEvent.click(screen.getByRole("button", {name: "Run Feasibility"}));
  expect(screen.getByText("3 KG short in baseline · 0 KG short in scenario")).toBeInTheDocument();
  expect(within(screen.getByRole("region",{name:"Remaining Material Shortages table"})).getByRole("cell",{name:"20"})).toBeVisible();
  expect(screen.getByRole("region", { name: "Selected order outcome" })).toHaveTextContent("Material Shortage");
  expect(screen.getByRole("link", {name: "Export Feasibility Report"})).toBeInTheDocument();
});

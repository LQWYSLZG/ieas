import { orderLink, focusedOrder } from "./order-focus";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { workspace } from "../../platform/workspace/store";
import { lotImportId, lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { ScheduleBoard, CapacityBoard } from "./Board";
import { productionPlanId } from "./planning";
import { productionWorkbook, readProductionWorkbook } from "./workbook";

afterEach(() => { cleanup(); workspace.clear(); });
const example = () => readProductionWorkbook(productionWorkbook(true));

it("retains a selected batch when checking stock and shows both schedule validity and material shortage", () => {
  const plan = example();
  workspace.publish(productionPlanId, "production", "Plan", { ...plan, sourceFiles: [] });
  workspace.publish(lotImportId, "inventory-lots", "Demo stock", {
    ...readLotWorkbook(lotTemplate(true), "lots.xlsx"), sourceFiles: [new File([""], "lots.xlsx")],
  });
  render(<MemoryRouter initialEntries={["/?view=mps"]}><ScheduleBoard plan={plan}/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /PLAN-2/ }));
  expect(screen.getByText("Snapshot Required")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Close"}));
  fireEvent.change(screen.getByLabelText("Inventory Snapshot"), {target: {value: JSON.stringify([lotImportId, workspace.revision()])}});
  fireEvent.click(screen.getByRole("button", { name: /PLAN-2/ }));
  const detail = within(screen.getByRole("region", {name:"Selected batch"}));
  expect(detail.getByText("Schedule Valid")).toBeInTheDocument();
  expect(detail.getByText("Material Shortage")).toBeInTheDocument();
  expect(detail.getByText(/3 KG short/)).toBeInTheDocument();
  expect(detail.getByRole("link", {name:"Compare Recovery Options"})).toHaveAttribute("href", "/" + orderLink("feasibility", "PLAN-2"));
});

it("shows tentative loads in the daily capacity and flags overbooking", () => {
  render(<MemoryRouter><CapacityBoard plan={example()}/></MemoryRouter>);
  expect(screen.getByText("400 firm · 200 tentative")).toBeInTheDocument();
  expect(screen.getByText("50 EA over capacity")).toBeInTheDocument();
  expect(screen.getByText("550 EA available")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("View"),{target:{value:"Capacity Exceptions"}});
  const exceptions = screen.getByRole("region",{name:"Capacity Exceptions table"});
  const overbooked = within(exceptions).getByRole("cell",{name:"-50"}).closest("tr")!;
  fireEvent.click(within(overbooked).getByRole("button"));
  expect(within(screen.getByRole("dialog")).getByText("50 EA over capacity")).toBeVisible();
});

it("keeps order identifiers out of navigation and ignores stale versioned references", () => {
  const data = { ...example(), sourceFiles: [] };
  workspace.publish(productionPlanId, "production", "Plan", data);
  const params = new URLSearchParams(orderLink("feasibility", "PLAN-2"));
  expect(params.toString()).not.toContain("PLAN-2");
  expect(focusedOrder(params)).toBe("PLAN-2");
  workspace.publish(productionPlanId, "production", "Replacement", data);
  expect(focusedOrder(params)).toBe("");
});

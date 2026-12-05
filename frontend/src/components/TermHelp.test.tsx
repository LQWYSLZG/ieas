import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TermHelp } from "./TermHelp";
import { TrendChart } from "../pages/inventory-assistant/TrendChart";

afterEach(cleanup);

it("explains a planning term on hover, focus or tap and dismisses on Escape and outside press", () => {
  render(<><TermHelp term="Inventory Snapshot"/><TermHelp term="File Name"/></>);
  const trigger = screen.getByRole("button", {name:"Inventory Snapshot"});
  fireEvent.pointerEnter(trigger, {pointerType:"mouse"});
  expect(trigger).toHaveAccessibleDescription(/dated version/);
  fireEvent.keyDown(document, {key:"Escape"});
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.focus(trigger);
  expect(screen.getByRole("tooltip")).toBeVisible();
  fireEvent.blur(trigger);
  fireEvent.click(trigger);
  expect(screen.getByRole("tooltip")).toBeVisible();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screen.queryByRole("button", {name:"File Name"})).toBeNull();
});

it("shows units, dates and signed values for the selected chart period and receipt event", () => {
  render(<TrendChart title="Projected Available Balance" labels={["2026-11-25","2026-11-26"]}
    series={[{name:"Closing balance",values:[-3.25,10]}]} unit="KG" period="Date"
    events={[{index:1,label:"Confirmed receipt"}]}/>);
  expect(screen.getByRole("img", {name:/KG by date/})).toBeVisible();
  expect(screen.getByText("-3.25 KG")).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:/Confirmed receipt/}));
  expect(screen.getByLabelText("Date")).toHaveValue("1");
  expect(screen.getByText("10 KG")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Date"), {target:{value:"0"}});
  expect(screen.getByText("-3.25 KG")).toBeVisible();
});

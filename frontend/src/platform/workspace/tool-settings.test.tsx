import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { workspace } from "./store";
import { clearToolSettings, ToolSettings, useToolSetting } from "./tool-settings";

function Setting({label}: {label:string}) {
  const [value, setValue] = useToolSetting("filter", "");
  return <input aria-label={label} value={value} onChange={event => setValue(event.target.value)}/>;
}

afterEach(() => { cleanup(); workspace.clear(); });

it("clears only the reset app and clears every app on a workspace reset", () => {
  render(<>
    <ToolSettings app="inventory"><Setting label="Inventory"/></ToolSettings>
    <ToolSettings app="manufacturing"><Setting label="Factory"/></ToolSettings>
  </>);
  const inventory = screen.getByLabelText("Inventory");
  const factory = screen.getByLabelText("Factory");
  fireEvent.change(inventory,{target:{value:"A"}});
  fireEvent.change(factory,{target:{value:"B"}});
  act(() => clearToolSettings("inventory"));
  expect(inventory).toHaveValue("");
  expect(factory).toHaveValue("B");
  act(() => workspace.clear());
  expect(factory).toHaveValue("");
});

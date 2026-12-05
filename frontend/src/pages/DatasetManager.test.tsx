import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { workspace } from "../platform/workspace/store";
import DatasetManager from "./DatasetManager";

afterEach(() => { cleanup(); workspace.clear(); vi.unstubAllGlobals(); });

it("restores the selected file, worksheet and page after leaving Database Management", () => {
  const requests = vi.fn();
  vi.stubGlobal("Worker", class {
    onmessage?: (event: {data: unknown}) => void;
    postMessage(request: {sheet?: string; rowOffset?: number; colOffset?: number}) {
      requests(request);
      this.onmessage?.({data:{sheets:["Orders","Quotes"], sheet:request.sheet || "Orders",
        rows:[["Example"]], columns:["A"], firstRow:(request.rowOffset ?? 0)+1, rowCount:90, colCount:22}});
    }
    terminate() {}
  });
  const file = new File(["example"], "factory.xlsx");
  workspace.publish("manufacturing-time-study","manufacturing","Factory",{sourceFiles:[file]});
  const open = () => render(<MemoryRouter><DatasetManager/></MemoryRouter>);
  const first = open();
  fireEvent.click(screen.getByRole("button",{name:"factory.xlsx"}));
  fireEvent.change(screen.getByLabelText("Worksheet"),{target:{value:"Quotes"}});
  fireEvent.click(screen.getByRole("button",{name:"Next rows"}));
  fireEvent.click(screen.getByRole("button",{name:"Next columns"}));
  first.unmount();
  open();
  expect(screen.getByLabelText("Worksheet")).toHaveValue("Quotes");
  expect(requests).toHaveBeenLastCalledWith({type:"open",file,sheet:"Quotes",rowOffset:40,colOffset:16});
});

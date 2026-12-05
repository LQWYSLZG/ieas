import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { manufacturingImportId, workspace } from "../../../../platform/workspace/store";
import { LayoutProvider, useLayout } from "../context/LayoutContext";
import { importTimeStudy } from "../utils/simulatorApi";
import { TimeStudyImporter } from "./TimeStudyImporter";

vi.mock("../utils/simulatorApi", () => ({ importTimeStudy: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  workspace.clear();
});

function StationCount() {
  return <output aria-label="Layout version">{useLayout().layout.schema_version}</output>;
}

it("publishes accepted workbooks and still installs the server's layout", async () => {
  const file = new File(["synthetic"], "routing.xlsx");
  vi.mocked(importTimeStudy).mockResolvedValue({
    layout: { schema_version: 4, sources: [], stations: [], buffers: [], sinks: [], operator_pools: [], connections: [] },
    report: [],
  });
  const view = render(<LayoutProvider shared><TimeStudyImporter /><StationCount /></LayoutProvider>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } });

  await waitFor(() => expect(view.getByLabelText("Layout version")).toHaveTextContent("4"));
  expect(importTimeStudy).toHaveBeenCalledWith([file], false);
  const entry = workspace.list().find(dataset => dataset.id === manufacturingImportId)!;
  expect(workspace.select("manufacturing", entry)?.data.sourceFiles).toEqual([file]);
  expect(workspace.select("inventory", entry)).toBeUndefined();
  view.unmount();

  const returned = render(<LayoutProvider shared><StationCount /></LayoutProvider>);
  expect(returned.getByLabelText("Layout version")).toHaveTextContent("4");
  act(() => workspace.remove(manufacturingImportId));
  expect(returned.getByLabelText("Layout version")).toHaveTextContent("3");
});

it("clears the simulator and rejects an import that resolves after Clear All", async () => {
  let finish!: (response: Awaited<ReturnType<typeof importTimeStudy>>) => void;
  vi.mocked(importTimeStudy).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = render(<LayoutProvider shared><TimeStudyImporter /><StationCount /></LayoutProvider>);
  const file = new File(["synthetic"], "late.xlsx");
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  act(() => workspace.clear());
  await act(async () => finish({
    layout: { schema_version: 4, sources: [], stations: [], buffers: [], sinks: [], operator_pools: [], connections: [] },
    report: [],
  }));
  expect(view.getByLabelText("Layout version")).toHaveTextContent("3");
  expect(workspace.list()).toEqual([]);
  expect(view.getByRole("alert")).toHaveTextContent("import was discarded");
});

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspace } from "../workspace/store";
import { productionPlanId } from "../../pages/production-assistant/planning";
import { productionWorkbook, readProductionWorkbook } from "../../pages/production-assistant/workbook";
import { useOperationalImport } from "./useOperationalImport";

class Reader {
  static instances: Reader[] = [];
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() { Reader.instances.push(this); }
}
const plan = () => readProductionWorkbook(productionWorkbook(true));
const file = () => Object.assign(new File(["bytes"], "plan.xlsx"), { arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(4)) });

beforeEach(() => { Reader.instances = []; vi.stubGlobal("Worker", Reader); });
afterEach(() => { cleanup(); workspace.clear(); vi.unstubAllGlobals(); });

describe("operational workbook import lifecycle", () => {
  it("publishes a completed worker result and terminates its reader", async () => {
    const { result } = renderHook(() => useOperationalImport("production"));
    await act(() => result.current.load(file()));
    const worker = Reader.instances[0];
    expect(result.current.busy).toBe(true);
    act(() => worker.onmessage?.({ data: { result: plan() } } as MessageEvent));
    expect(workspace.list()[0].kind).toBe("production");
    expect(result.current.busy).toBe(false);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it.each(["clear", "replace", "cancel", "unmount"])("discards late worker responses after %s", async action => {
    workspace.publish(productionPlanId, "production", "Original", { ...plan(), sourceFiles: [file()] });
    const { result, unmount } = renderHook(() => useOperationalImport("production"));
    await act(() => result.current.load(file()));
    const worker = Reader.instances[0];
    act(() => {
      if (action === "clear") workspace.clear();
      if (action === "replace") workspace.publish(productionPlanId, "production", "Replacement", { ...plan(), sourceFiles: [] });
      if (action === "cancel") result.current.cancel();
      if (action === "unmount") unmount();
    });
    const before = workspace.list();
    act(() => worker.onmessage?.({ data: { result: plan() } } as MessageEvent));
    expect(workspace.list()).toBe(before);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("keeps existing imports after parse errors and rejects unsupported input before spawning", async () => {
    workspace.publish(productionPlanId, "production", "Original", { ...plan(), sourceFiles: [file()] });
    const original = workspace.list();
    const { result } = renderHook(() => useOperationalImport("production"));
    await act(() => result.current.load(new File(["text"], "wrong.csv")));
    expect(Reader.instances).toHaveLength(0);
    expect(result.current.error).toContain("Excel workbook");
    await act(() => result.current.load(file()));
    act(() => Reader.instances[0].onmessage?.({ data: { error: "MPS, row 2: invalid date" } } as MessageEvent));
    expect(workspace.list()).toBe(original);
    expect(result.current.error).toContain("row 2");
    expect(result.current.busy).toBe(false);
  });

  it("drops a file still being read when Clear All occurs", async () => {
    let finish!: (bytes: ArrayBuffer) => void;
    const pending = Object.assign(new File(["x"], "plan.xlsx"), {
      arrayBuffer: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }),
    });
    const { result } = renderHook(() => useOperationalImport("production"));
    let running!: Promise<void>;
    act(() => { running = result.current.load(pending); });
    act(() => workspace.clear());
    await act(async () => { finish(new ArrayBuffer(1)); await running; });
    expect(Reader.instances).toHaveLength(0);
    expect(workspace.list()).toHaveLength(0);
  });
});

import { useCallback, useEffect, useRef, useState } from "react";
import { lotImportId, type LotImport } from "../../pages/inventory-assistant/lots";
import { productionPlanId, type ProductionPlan } from "../../pages/production-assistant/planning";
import { workspace } from "../workspace/store";

type Profile = "production" | "inventory-lots";

export function useOperationalImport(kind: Profile) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<{ stop: () => void }>();
  const mounted = useRef(true);
  const id = kind === "production" ? productionPlanId : lotImportId;

  const cancel = useCallback(() => {
    active.current?.stop();
    active.current = undefined;
    if (mounted.current) setBusy(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancel(); };
  }, [cancel]);

  async function load(file: File) {
    cancel();
    setError("");
    const maxMB = kind === "production" ? 8 : 5;
    const supported = kind === "production" ? /\.(xlsx|xls)$/i : /\.(xlsx|xls|csv)$/i;
    if (!file.size || file.size > maxMB * 1024 * 1024 || !supported.test(file.name)) {
      setError(`Choose ${kind === "production" ? "an Excel workbook" : "an Excel workbook or lots CSV"} up to ${maxMB} MB.`);
      return;
    }
    const previous = workspace.list().find(dataset => dataset.id === id);
    const clearVersion = workspace.clearVersion();
    let worker: Worker | undefined;
    let unsubscribe = () => {};
    const task = {
      stop() { worker?.terminate(); unsubscribe(); },
    };
    active.current = task;
    unsubscribe = workspace.subscribe(() => {
      if (workspace.clearVersion() !== clearVersion || workspace.list().find(dataset => dataset.id === id) !== previous) cancel();
    });
    setBusy(true);
    function fail(message: string) {
      if (active.current !== task || !mounted.current) return;
      cancel();
      setError(message);
    }
    try {
      const bytes = await file.arrayBuffer();
      if (active.current !== task || !mounted.current) return;
      worker = new Worker(new URL("./operational.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = () => fail("The workbook reader stopped. Try uploading the file again.");
      worker.onmessage = ({ data }: MessageEvent<{ result?: ProductionPlan | LotImport; error?: string }>) => {
        if (active.current !== task || !mounted.current) return;
        if (data.error || !data.result) { fail(data.error ?? "The workbook could not be read."); return; }
        cancel();
        if (kind === "production") workspace.publish(id, kind, "Production Plan", {
          ...data.result as ProductionPlan, sourceFiles: [file],
        });
        else workspace.publish(id, kind, "Materials & Lots", {
          ...data.result as LotImport, sourceFiles: [file],
        });
      };
      worker.postMessage({ kind, bytes, name: file.name }, [bytes]);
    } catch (error) {
      fail(error instanceof Error ? error.message : "The file could not be opened.");
    }
  }

  return { load, cancel, busy, error, clearError: () => setError("") };
}

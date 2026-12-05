import { useToolSetting } from "../../platform/workspace/tool-settings";
import { WorkbookLink } from "./PlanningGuide";
import { ExamplePicker } from "../../components/ImportHelp";
import { productionWorkbook } from "./workbook";
import { lotTemplate } from "../inventory-assistant/lots";
import { useEffect, useRef, useState } from "react";
import { asset } from "../../lib/asset";
import { workspace } from "../../platform/workspace/store";

const options = [
  { value: "matcha", label: "Matcha Soda Production", description: "Check flavor recipes, production orders and expiring lots." },
  { value: "basic", label: "Basic Batch Plan", description: "Explore a small schedule with matching lot balances and receipts." },
];

export default function MatchaExample({ load, disabled, hasImports }: { hasImports: boolean; load: (files: File[]) => Promise<void>; disabled: boolean }) {
  const [value, setValue] = useToolSetting("MatchaExample.value", "matcha");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>();
  useEffect(() => {
    if (disabled) request.current?.abort();
    return () => { request.current?.abort(); };
  }, [disabled]);
  async function openExample() {
    if (disabled || reading) return;
    const controller = new AbortController();
    const startRevision = workspace.revision();
    request.current = controller;
    setReading(true); setError("");
    try {
      const files = value === "basic" ? [
        new File([productionWorkbook(true)], "FORGEYI-Production-Example.xlsx"),
        new File([lotTemplate(true)], "FORGEYI-Lots-Example.xlsx")
      ] : await Promise.all(["Matcha_Soda_Production_Plan.xlsx", "Matcha_Soda_Lots_and_Receipts.xlsx"].map(async name => {
        const result = await fetch(asset("/examples/matcha/" + name), { signal: controller.signal });
        if (!result.ok) throw Error("Could not open the example. Please retry.");
        return new File([await result.blob()], name);
      }));
      if (!controller.signal.aborted && startRevision === workspace.revision()) await load(files);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not open the example.");
    } finally { setReading(false); }
  }
  return <><ExamplePicker options={options} value={value} onChange={setValue} onLoad={() => void openExample()}
    disabled={disabled || reading} busy={reading}
    message={hasImports ? "Remove the current planning files before loading an example." : undefined}>
    {value === "basic" && <div className="sc-help-downloads">
      <WorkbookLink name="FORGEYI-Production-Example.xlsx" generate={() => productionWorkbook(true)}>Download Production Example</WorkbookLink>
      <WorkbookLink name="FORGEYI-Lots-Example.xlsx" generate={() => lotTemplate(true)}>Download Matching Lot Example</WorkbookLink>
    </div>}
    </ExamplePicker>
    {error && <p role="alert">{error}</p>}</>;
}

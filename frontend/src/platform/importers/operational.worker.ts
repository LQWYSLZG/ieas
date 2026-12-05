import { readLotWorkbook } from "../../pages/inventory-assistant/lots";
import { readProductionWorkbook } from "../../pages/production-assistant/workbook";

self.onmessage = ({ data }: MessageEvent<{ kind: "production" | "inventory-lots"; bytes: ArrayBuffer; name: string }>) => {
  try {
    const result = data.kind === "production" ? readProductionWorkbook(data.bytes) : readLotWorkbook(data.bytes, data.name);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "The workbook could not be read." });
  }
};

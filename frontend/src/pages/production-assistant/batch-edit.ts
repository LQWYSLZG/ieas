import { workspace } from "../../platform/workspace/store";
import * as XLSX from "xlsx";
import { analyzePlan, type ScheduleLine } from "./planning";
import { readProductionWorkbook } from "./workbook";

export type Batch = Omit<ScheduleLine, "source">;

export function reviseSchedule(bytes: ArrayBuffer, batch: Batch, existingId?: string) {
  const input = XLSX.read(bytes, { type: "array" });
  const plan = readProductionWorkbook(bytes);
  const current = plan.schedule.find(order => order.id === existingId);
  if (existingId && !current) throw Error("The selected batch is no longer in this schedule.");
  if (plan.schedule.some(order => order.id === batch.id && order !== current))
    throw Error("This order ID already exists. Choose a unique order ID.");

  // Keep the production sheets and their row addresses for source tracing.
  const book = XLSX.utils.book_new();
  if (input.Workbook?.WBProps) book.Workbook = { WBProps: input.Workbook.WBProps };
  for (const sheet of ["BOM", "MPS", "Co-Packer Slots", "Supplier Terms"]) {
    if (input.Sheets[sheet]) XLSX.utils.book_append_sheet(book, input.Sheets[sheet], sheet);
  }
  const sheet = book.Sheets.MPS;
  const range = XLSX.utils.decode_range(sheet["!ref"]!);
  const values: Record<string, string | number> = {
    "order id": batch.id, "finished sku": batch.sku, revision: batch.revision,
    site: batch.site, "production date": batch.date, "slot id": batch.slot,
    quantity: batch.quantity, unit: batch.unit, status: batch.status,
  };
  if (batch.destination) {
    const route = { "Delivery Destination": batch.destination, "Transit Days": batch.transitDays ?? 0 };
    const headers = new Set(Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) =>
      String(sheet[XLSX.utils.encode_cell({r:range.s.r,c:range.s.c+i})]?.v ?? "").trim().toLowerCase()));
    for (const [key, value] of Object.entries(route)) {
      if (!headers.has(key.toLowerCase())) {
        const address = XLSX.utils.encode_cell({ r:range.s.r, c:++range.e.c });
        sheet[address] = { t:"s", v:key };
      }
      values[key.toLowerCase()] = value;
    }
  }
  // Editing a routed order in the ordinary editor preserves the shipping assumptions in its MPS row.
  if (current?.destination && current.site !== batch.site && !batch.destination)
    throw Error("Changing the producing site requires reviewing this batch’s delivery route in the source workbook.");
  const row = current ? current.source.row - 1 : range.e.r + 1;
  for (let col = range.s.c; col <= range.e.c; col++) {
    const header = String(sheet[XLSX.utils.encode_cell({ r: range.s.r, c: col })]?.v ?? "").trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(values, header)) continue;
    const value = values[header];
    sheet[XLSX.utils.encode_cell({ r: row, c: col })] = { t: typeof value === "number" ? "n" : "s", v: value };
  }
  range.e.r = Math.max(range.e.r, row);
  sheet["!ref"] = XLSX.utils.encode_range(range);
  const output: ArrayBuffer = XLSX.write(book, { type: "array", bookType: "xlsx" });
  const next = readProductionWorkbook(output);
  const check = analyzePlan(next).checks.find(entry => entry.line.id === batch.id);
  if (!check || check.issues.length) throw Error(check?.issues.join(". ") || "The batch could not be validated.");
  return { bytes: output, plan: next };
}

// A revised workbook keeps file, cell addresses and published plan version in sync.
export async function saveBatchRevision(
  dataset: { id: string; version: number; data: { sourceFiles: File[] } },
  batch: Batch,
  existingId: string | undefined,
  isCurrent: () => boolean,
) {
  const source = dataset.data.sourceFiles[0];
  if (!source) throw Error("A production source workbook is required.");
  const changed = reviseSchedule(await source.arrayBuffer(), batch, existingId);
  if (!isCurrent() || !workspace.select("production", dataset)) throw Error("The planning inputs changed. Review the current plan before saving.");
  const stem = source.name.replace(/\.(xlsx|xls)$/i, "").replace(/-schedule-v\d+$/, "");
  const file = new File([changed.bytes], stem + "-schedule-v" + (workspace.revision() + 1) + ".xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  workspace.publish(dataset.id, "production", "Production Plan", { ...changed.plan, sourceFiles: [file] });
}

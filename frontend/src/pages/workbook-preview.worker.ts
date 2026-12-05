import * as XLSX from "xlsx";

import { ROWS_PER_PAGE, COLUMNS_PER_PAGE, type WorkbookPreview } from "./workbook-preview";

type Request =
  | { type: "open"; file: File; sheet?: string; rowOffset?: number; colOffset?: number }
  | { type: "page"; sheet: string; rowOffset: number; colOffset: number };

let workbook: XLSX.WorkBook | undefined;

function preview(sheet: string, rowOffset: number, colOffset: number): WorkbookPreview {
  if (!workbook || !workbook.SheetNames.includes(sheet)) throw Error("Worksheet unavailable.");
  const cells = workbook.Sheets[sheet];
  const range = cells["!ref"] && XLSX.utils.decode_range(cells["!ref"]);
  if (!range) {
    return { sheets: workbook.SheetNames, sheet, rows: [], columns: [], firstRow: 1, rowCount: 0, colCount: 0 };
  }
  const rowCount = range.e.r - range.s.r + 1;
  const colCount = range.e.c - range.s.c + 1;
  const row = range.s.r + rowOffset;
  const col = range.s.c + colOffset;
  const columns = Array.from({ length: Math.max(0, Math.min(COLUMNS_PER_PAGE, colCount - colOffset)) },
    (_, i) => XLSX.utils.encode_col(col + i));
  const rows = Array.from({ length: Math.max(0, Math.min(ROWS_PER_PAGE, rowCount - rowOffset)) }, (_, i) =>
    columns.map((_, j) => {
      const cell = cells[XLSX.utils.encode_cell({ r: row + i, c: col + j })];
      return cell ? XLSX.utils.format_cell(cell) : "";
    })
  );
  return { sheets: workbook.SheetNames, sheet, rows, columns, firstRow: row + 1, rowCount, colCount };
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if (data.type === "open") {
      workbook = XLSX.read(await data.file.arrayBuffer(), { type: "array", raw: true });
      self.postMessage(preview(data.sheet || workbook.SheetNames[0], data.rowOffset ?? 0, data.colOffset ?? 0));
    } else {
      self.postMessage(preview(data.sheet, data.rowOffset, data.colOffset));
    }
  } catch {
    self.postMessage({ error: "This workbook could not be displayed." });
  }
};

import * as XLSX from "xlsx";

export const lotImportId = "inventory-material-lots";
export const lotColumns = ["Snapshot Date", "SKU", "Location", "Lot ID", "Unit", "On Hand", "Reserved", "Use By", "QC Status"];
export const receiptColumns = ["Receipt ID", "SKU", "Location", "Unit", "Quantity", "Expected Date", "Status"];
const qcStatuses = ["released", "hold", "pending", "rejected", "unknown"] as const;
type QcStatus = typeof qcStatuses[number];
type Source = { sheet: string; row: number };
type ItemLocation = { sku: string; location: string; unit: string; source: Source };
type Lot = ItemLocation & { id: string; onHand: number; reserved: number; useBy: string | null; qc: QcStatus; expiryRequired?: boolean };
type Receipt = ItemLocation & { id: string; quantity: number; expected: string; status: "confirmed" | "tentative" };
export type LotImport = { snapshotDate: string; lots: Lot[]; receipts: Receipt[] };

function parseDate(value: unknown, date1904: boolean) {
  if (typeof value === "number") {
    const parsed = Number.isInteger(value) && XLSX.SSF.parse_date_code(value, { date1904 });
    if (!parsed) return null;
    value = [parsed.y, parsed.m, parsed.d].map((part, i) => String(part).padStart(i ? 2 : 4, "0")).join("-");
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const iso = value.trim();
  const millis = Date.parse(iso);
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === iso ? iso : null;
}

function records(sheet: XLSX.WorkSheet, name: string, columns: string[]) {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: true, raw: true });
  const first = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r + 1 : 1;
  const headers = (rows[0] ?? []).map(value => String(value ?? "").trim().toLowerCase());
  const indexes = new Map([...columns, ...(!columns.includes("Receipt ID") ? ["Expiry Required"] : [])].map(column => {
    const matches = headers.flatMap((header, i) => header === column.toLowerCase() ? [i] : []);
    if (column === "Expiry Required" && !matches.length) return [column, -1] as const;
    if (matches.length !== 1) throw Error(`${name}: expected one "${column}" column.`);
    return [column, matches[0]] as const;
  }));
  return rows.slice(1).flatMap((cells, index) => {
    if (!cells.some(cell => String(cell ?? "").trim() !== "")) return [];
    const source = { sheet: name, row: first + index + 1 };
    const raw = (column: string) => cells[indexes.get(column)!];
    const text = (column: string) => String(raw(column) ?? "").trim();
    function fail(message: string): never { throw Error(`${name}, row ${source.row}: ${message}`); }
    function required(column: string) { return text(column) || fail(`${column} is required.`); }
    function quantity(column: string, blankAsZero = false) {
      const value = text(column);
      if (!value && blankAsZero) return 0;
      if (!/^\d+(?:\.\d{1,3})?$/.test(value) || Number(value) > 1e9) {
        fail(`${column} must be between 0 and 1,000,000,000 with up to three decimal places.`);
      }
      return Number(value);
    }
    return [{ source, text, raw, required, quantity, fail }];
  });
}

export function readLotWorkbook(bytes: ArrayBuffer, fileName: string): LotImport {
  const isCsv = /\.csv$/i.test(fileName);
  if (!isCsv && !/\.xlsx?$/i.test(fileName) && !/\.xls$/i.test(fileName))
    throw Error("Choose an Excel workbook or a lots CSV.");
  const workbook = XLSX.read(bytes, { type: "array", raw: true, sheetRows: 10002 });
  const lotsName = isCsv ? workbook.SheetNames[0] : "Lots";
  const lotsSheet = workbook.Sheets[lotsName];
  if (!lotsSheet) throw Error('The workbook needs a "Lots" worksheet.');
  const date1904 = !!workbook.Workbook?.WBProps?.date1904;
  const seenLots = new Set<string>();
  const seenReceipts = new Set<string>();
  let snapshotDate = "";
  function bounded(sheet: XLSX.WorkSheet, name: string, columns: string[]) {
    const ref = sheet["!fullref"] ?? sheet["!ref"];
    if (ref) {
      const range = XLSX.utils.decode_range(ref);
      if (range.e.r - range.s.r > 10000 || range.e.c - range.s.c > 63) throw Error(`${name}: use at most 10,000 data rows and 64 columns.`);
    }
    for (const [address, cell] of Object.entries(sheet)) {
      if (!address.startsWith("!") && cell?.f) throw Error(`${name}, cell ${address}: replace formulas with verified values before importing.`);
    }
    return records(sheet, name, columns);
  }
  const lots = bounded(lotsSheet, lotsName, lotColumns).map(row => {
    const snapshot = parseDate(row.raw("Snapshot Date"), date1904) ?? row.fail("Snapshot Date must be YYYY-MM-DD or an Excel date.");
    if (snapshotDate && snapshotDate !== snapshot) row.fail("All lots must share the same Snapshot Date.");
    snapshotDate = snapshot;
    const sku = row.required("SKU"), location = row.required("Location"), id = row.required("Lot ID");
    const key = JSON.stringify([sku, location, id]);
    if (seenLots.has(key)) row.fail("Duplicate SKU, location and lot ID.");
    seenLots.add(key);
    const onHand = row.quantity("On Hand"), reserved = row.quantity("Reserved", true);
    if (reserved > onHand) row.fail("Reserved quantity exceeds on-hand stock.");
    const useBy = parseDate(row.raw("Use By"), date1904);
    if (row.text("Use By") && !useBy) row.fail("Use By must be YYYY-MM-DD or an Excel date.");
    const qc = row.text("QC Status").toLowerCase() || "unknown";
    if (!qcStatuses.includes(qc as QcStatus)) row.fail("QC Status must be Released, Hold, Pending, Rejected or Unknown.");
    const expiry = row.text("Expiry Required").toLowerCase();
    if (expiry && expiry !== "yes" && expiry !== "no") row.fail("Expiry Required must be Yes or No.");
    if (expiry === "no" && useBy) row.fail("A non-expiring lot must have a blank Use By date.");
    return { sku, location, id, unit: row.required("Unit").toUpperCase(), onHand, reserved, useBy, qc: qc as QcStatus, expiryRequired: expiry !== "no", source: row.source };
  });
  if (!lots.length) throw Error("Add at least one lot balance.");
  const receipts = workbook.Sheets.Receipts ? bounded(workbook.Sheets.Receipts, "Receipts", receiptColumns).map(row => {
    const id = row.required("Receipt ID");
    if (seenReceipts.has(id)) row.fail("Duplicate receipt ID. Use a unique ID for each partial receipt.");
    seenReceipts.add(id);
    const status = row.required("Status").toLowerCase();
    if (status !== "confirmed" && status !== "tentative") row.fail("Status must be Confirmed or Tentative.");
    const quantity = row.quantity("Quantity");
    if (!quantity) row.fail("Quantity must be positive.");
    const expected = parseDate(row.raw("Expected Date"), date1904) ?? row.fail("Expected Date must be YYYY-MM-DD or an Excel date.");
    return { id, sku: row.required("SKU"), location: row.required("Location"), unit: row.required("Unit").toUpperCase(),
      quantity, expected, status: status as Receipt["status"], source: row.source };
  }) : [];
  return { snapshotDate, lots, receipts };
}

export function evaluateLots(data: LotImport, useDate: string) {
  if (!parseDate(useDate, false) || useDate < data.snapshotDate) return [];
  return data.lots.map(lot => {
    const free = (Math.round(lot.onHand * 1000) - Math.round(lot.reserved * 1000)) / 1000;
    const reason = lot.qc !== "released" ? `QC: ${lot.qc}`
      : !lot.useBy && lot.expiryRequired !== false ? "Use-by date missing"
      : lot.useBy && lot.useBy < useDate ? "Expired"
      : !free ? "No unreserved quantity"
      : "Eligible";
    return { ...lot, reason, available: reason === "Eligible" ? free : 0 };
  }).sort((a, b) => a.sku.localeCompare(b.sku) || a.location.localeCompare(b.location) ||
    a.unit.localeCompare(b.unit) || Number(b.available > 0) - Number(a.available > 0) ||
    (a.useBy ?? "9999").localeCompare(b.useBy ?? "9999") || a.id.localeCompare(b.id));
}

export function lotTemplate(example = false) {
  const workbook = XLSX.utils.book_new();
  const demoLots = [
    ["2026-12-01", "TEA", "DEMO-PACKER", "TEA-EARLY", "KG", 8, 2, "2026-12-07", "Released"],
    ["2026-12-01", "TEA", "DEMO-PACKER", "TEA-LATER", "KG", 6, 0, "2026-12-25", "Released"],
    ["2026-12-01", "TEA", "DEMO-PACKER", "TEA-EXPIRED", "KG", 12, 0, "2026-12-06", "Released"],
    ["2026-12-01", "TEA", "DEMO-PACKER", "TEA-HOLD", "KG", 20, 0, "2026-12-09", "Hold"],
    ["2026-12-01", "ORIGINAL-FLAVOR", "DEMO-PACKER", "ORIGINAL-1", "KG", 5, 0, "2026-12-31", "Released"],
    ["2026-12-01", "LEMON-FLAVOR", "DEMO-PACKER", "LEMON-1", "KG", 4.4, 0, "2026-12-31", "Released"],
    ["2026-12-01", "BOTTLE", "DEMO-PACKER", "BOTTLE-1", "EA", 430, 0, "2026-12-31", "Released"],
  ];
  const demoReceipts = [
    ["TEA-PO-1", "TEA", "DEMO-PACKER", "KG", 3, "2026-12-07", "Confirmed"],
    ["TEA-PO-2", "TEA", "DEMO-PACKER", "KG", 50, "2026-12-08", "Confirmed"],
    ["BOTTLE-PO-1", "BOTTLE", "DEMO-PACKER", "EA", 24, "2026-12-08", "Confirmed"],
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[...lotColumns, "Expiry Required"], ...(example ? demoLots : [])]), "Lots");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([receiptColumns, ...(example ? demoReceipts : [])]), "Receipts");
  return XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
}

import * as XLSX from "xlsx";
import { bomKey, type BomRevision, type CapacitySlot, type ProductionPlan, type ScheduleLine } from "./planning";

import { materialKey } from "./mrp";

const supplierHeaders = ["Component ID", "Site", "Unit", "Supplier", "Lead Days", "Minimum Order", "Pack Multiple", "Capacity Per Delivery"];
const bomHeaders = ["Finished SKU", "Revision", "Effective From", "Effective Through", "Batch Output", "Output Unit", "Yield %",
  "Component ID", "Component Quantity", "Component Unit", "Scrap Allowance %"];
const mpsHeaders = ["Order ID", "Finished SKU", "Revision", "Site", "Production Date", "Slot ID", "Quantity", "Unit", "Status"];
const slotHeaders = ["Slot ID", "Site", "Production Date", "Time Zone", "Unit", "Minimum Batch", "Capacity", "Status"];

function isoDate(value: unknown, date1904: boolean) {
  if (typeof value === "number") {
    const day = Number.isInteger(value) && XLSX.SSF.parse_date_code(value, { date1904 });
    if (!day) return null;
    value = `${String(day.y).padStart(4, "0")}-${String(day.m).padStart(2, "0")}-${String(day.d).padStart(2, "0")}`;
  }
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === text ? text : null;
}

function readSheet(book: XLSX.WorkBook, name: string, required: string[]) {
  const sheet = book.Sheets[name];
  if (!sheet) throw Error(`Missing the "${name}" worksheet.`);
  const address = sheet["!fullref"] ?? sheet["!ref"];
  const range = address && XLSX.utils.decode_range(address);
  if (range && (range.e.r - range.s.r > 5000 || range.e.c - range.s.c > 63))
    throw Error(`${name}: use at most 5,000 data rows and 64 columns.`);
  for (const [address, cell] of Object.entries(sheet)) {
    if (!address.startsWith("!") && cell?.f) throw Error(`${name}, cell ${address}: replace formulas with verified values before importing.`);
  }
  const cells = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: true });
  const header = (cells[0] ?? []).map(cell => String(cell ?? "").trim().toLowerCase());
  const columns = new Map(required.map(key => {
    const indexes = header.flatMap((label, i) => label === key.toLowerCase() ? [i] : []);
    if (indexes.length !== 1) throw Error(`${name}: expected one "${key}" column.`);
    return [key, indexes[0]] as const;
  }));
  if (name === "BOM") {
    const supplyIndexes = header.flatMap((label, i) => label === "component supply" ? [i] : []);
    if (supplyIndexes.length > 1) throw Error("BOM: use at most one Component Supply column.");
    if (supplyIndexes.length) columns.set("Component Supply", supplyIndexes[0]);
  }
  if (name === "MPS") {
    for (const key of ["Delivery Destination", "Transit Days"]) {
      const indexes = header.flatMap((label, i) => label === key.toLowerCase() ? [i] : []);
      if (indexes.length > 1) throw Error("MPS: duplicate " + key + " column.");
      if (indexes.length) columns.set(key, indexes[0]);
    }
  }
  const levelIndexes = name === "BOM" ? header.flatMap((label, index) =>
    ["level", "bom level", "hierarchy level", "component level"].includes(label) ? [index] : []) : [];
  const parentIndexes = name === "BOM" ? header.flatMap((label, index) =>
    ["parent", "parent sku", "parent item", "parent item id", "parent id", "parent component id"].includes(label) ? [index] : []) : [];
  const levelsByRecipe = new Map<string, string>();
  return cells.slice(1).flatMap((cells, i) => {
    if (!cells.some(value => String(value ?? "").trim())) return [];
    const source = { sheet: name, row: (range ? range.s.r : 0) + i + 2 };
    const fail = (reason: string): never => { throw Error(`${name}, row ${source.row}: ${reason}`); };
    const cell = (key: string) => cells[columns.get(key)!];
    const text = (key: string) => String(cell(key) ?? "").trim();
    const requireText = (key: string) => text(key) || fail(`${key} is required.`);
    if (name === "BOM") {
      for (const index of levelIndexes) {
        const level = String(cells[index] ?? "").trim();
        if (!level) continue;
        const key = bomKey(text("Finished SKU"), text("Revision"));
        const prior = levelsByRecipe.get(key);
        if (!/^[01]$/.test(level) || (prior !== undefined && level !== prior))
          fail("Unsupported BOM hierarchy. Upload one direct component per finished SKU and revision.");
        levelsByRecipe.set(key, level);
      }
      for (const index of parentIndexes) {
        const parent = String(cells[index] ?? "").trim();
        if (parent && parent !== text("Finished SKU"))
          fail("Nested BOM parent detected. Upload one direct component per finished SKU and revision.");
      }
    }
    function number(key: string, min: number, max: number, fallback?: number) {
      const raw = text(key);
      if (!raw && fallback !== undefined) return fallback;
      const value = Number(raw);
      if (!/^\d+(?:\.\d{1,3})?$/.test(raw) || value < min || value > max) {
        fail(`${key} (“${raw.slice(0,80) || "blank"}”) must be between ${min} and ${max}, with at most three decimals.`);
      }
      return value;
    }
    function date(key: string) {
      return isoDate(cell(key), Boolean(book.Workbook?.WBProps?.date1904)) ?? fail(`${key} must be an Excel date or YYYY-MM-DD. Found “${text(key).slice(0,80) || "blank"}”.`);
    }
    function choice<const T extends string>(key: string, values: readonly T[]): T {
      const value = requireText(key).toLowerCase();
      if (!values.includes(value as T)) fail(`${key} must be ${values.join(", ")}. Found “${value.slice(0,80)}”.`);
      return value as T;
    }
    return [{ source, fail, text, requireText, number, date, choice }];
  });
}

export function readProductionWorkbook(bytes: ArrayBuffer): ProductionPlan {
  const book = XLSX.read(bytes, { type: "array", sheetRows: 5002 });
  const revisions = new Map<string, BomRevision>();
  const componentIds = new Map<string, Set<string>>();
  const stockedRows = new Set<number>();
  for (const row of readSheet(book, "BOM", bomHeaders)) {
    const sku = row.requireText("Finished SKU"), revision = row.requireText("Revision");
    const key = bomKey(sku, revision);
    const effectiveFrom = row.date("Effective From");
    const effectiveThrough = row.text("Effective Through") ? row.date("Effective Through") : null;
    if (effectiveThrough && effectiveThrough < effectiveFrom) row.fail("Effective Through is before Effective From.");
    const batchOutput = row.number("Batch Output", 0.001, 1e9);
    const outputUnit = row.requireText("Output Unit").toUpperCase();
    const yieldPercent = row.number("Yield %", 0.001, 100);
    const existing = revisions.get(key);
    if (existing && (existing.effectiveFrom !== effectiveFrom || existing.effectiveThrough !== effectiveThrough ||
      existing.batchOutput !== batchOutput || existing.outputUnit !== outputUnit || existing.yieldPercent !== yieldPercent)) {
      row.fail("Rows for one SKU and revision must agree on dates, output basis, and yield.");
    }
    const bom = existing ?? { sku, revision, effectiveFrom, effectiveThrough, batchOutput, outputUnit, yieldPercent, components: [] };
    const id = row.requireText("Component ID");
    const supply = row.text("Component Supply").toLowerCase();
    if (supply && supply !== "stocked") row.fail("Component Supply accepts Stocked for components supplied from inventory or receipts. Nested manufacturing requires multilevel planning.");
    if (supply === "stocked") stockedRows.add(row.source.row);
    const ids = componentIds.get(key) ?? new Set<string>();
    if (ids.has(id)) row.fail("Duplicate component in this BOM revision.");
    ids.add(id);
    componentIds.set(key, ids);
    bom.components.push({
      id,
      quantity: row.number("Component Quantity", 0.001, 1e9),
      unit: row.requireText("Component Unit").toUpperCase(),
      scrapPercent: row.number("Scrap Allowance %", 0, 100, 0),
      source: row.source,
    });
    revisions.set(key, bom);
  }

  const parentIds = new Set([...revisions.values()].map(bom => bom.sku));
  for (const bom of revisions.values()) {
    for (const component of bom.components) {
      if (component.id === bom.sku) throw Error(`BOM, row ${component.source.row}: a finished SKU cannot be its own direct component.`);
      if (parentIds.has(component.id) && !stockedRows.has(component.source.row)) {
        throw Error(`BOM, row ${component.source.row}: ${component.id} also has a BOM. Nested production formulas require multilevel planning. Upload a single-level plan. For a component supplied independently from stock or receipts, set Component Supply to Stocked on its line.`);
      }
    }
  }

  const orderIds = new Set<string>();
  const schedule: ScheduleLine[] = readSheet(book, "MPS", mpsHeaders).map(row => {
    const id = row.requireText("Order ID");
    if (orderIds.has(id)) row.fail("Duplicate order ID.");
    orderIds.add(id);
    const destination = row.text("Delivery Destination");
    const transit = row.text("Transit Days");
    if (Boolean(destination) !== Boolean(transit)) row.fail("Provide both Delivery Destination and Transit Days.");
    const transitDays = transit ? row.number("Transit Days", 0, 3660) : undefined;
    if (transitDays !== undefined && !Number.isInteger(transitDays)) row.fail("Transit Days must be whole days.");
    return {
      id, ...(destination && {destination, transitDays}), sku: row.requireText("Finished SKU"), revision: row.requireText("Revision"), site: row.requireText("Site"),
      date: row.date("Production Date"), slot: row.requireText("Slot ID"), quantity: row.number("Quantity", 0.001, 1e9),
      unit: row.requireText("Unit").toUpperCase(), status: row.choice("Status", ["firm", "tentative"]), source: row.source,
    };
  });

  const slotIds = new Set<string>(), siteDates = new Set<string>();
  const slots: CapacitySlot[] = readSheet(book, "Co-Packer Slots", slotHeaders).map(row => {
    const id = row.requireText("Slot ID"), site = row.requireText("Site"), date = row.date("Production Date");
    const siteDate = JSON.stringify([site, date]);
    if (slotIds.has(id)) row.fail("Duplicate slot ID.");
    if (siteDates.has(siteDate)) row.fail("Use one aggregate slot per site and local date.");
    slotIds.add(id);
    siteDates.add(siteDate);
    const timeZone = row.requireText("Time Zone");
    try { new Intl.DateTimeFormat("en-US", { timeZone }); }
    catch { row.fail("Time Zone must be an IANA zone such as America/New_York."); }
    const status = row.choice("Status", ["confirmed", "tentative", "unavailable"]);
    const minBatch = row.number("Minimum Batch", 0, 1e9);
    const capacity = row.number("Capacity", status === "unavailable" ? 0 : 0.001, 1e9);
    if (status !== "unavailable" && minBatch > capacity) row.fail("Minimum Batch exceeds Capacity.");
    return { id, site, date, timeZone, unit: row.requireText("Unit").toUpperCase(), minBatch, capacity, status, source: row.source };
  });
  if (!schedule.length && (!revisions.size || !slots.length)) throw Error("Supply a BOM and co-packer slot to start an empty schedule.");
  const estimatedRequirements = schedule.reduce((count, line) =>
    count + (revisions.get(bomKey(line.sku, line.revision))?.components.length ?? 0), 0);
  if (estimatedRequirements > 50000) throw Error("Split this plan into workbooks with at most 50,000 order-component combinations.");
  const supplierKeys = new Set<string>();
  const supplierTerms = book.Sheets["Supplier Terms"] ? readSheet(book, "Supplier Terms", supplierHeaders).map(row => {
    const component = row.requireText("Component ID"), site = row.requireText("Site");
    const unit = row.requireText("Unit").toUpperCase();
    const key = materialKey(component, site, unit);
    if (supplierKeys.has(key)) row.fail("Use one supplier term per component, site and unit.");
    supplierKeys.add(key);
    const leadDays = row.number("Lead Days", 0, 3660);
    if (!Number.isInteger(leadDays)) row.fail("Lead Days must be whole calendar days.");
    return { component, site, unit, supplier: row.requireText("Supplier"), leadDays,
      minimum: row.number("Minimum Order", 0, 1e9), multiple: row.number("Pack Multiple", 0.001, 1e9),
      capacity: row.number("Capacity Per Delivery", 0, 1e9), source: row.source };
  }) : [];
  return { boms: [...revisions.values()], schedule, slots, supplierTerms };
}

export function productionWorkbook(example = false): ArrayBuffer {
  const book = XLSX.utils.book_new();
  const flavors = ["ORIGINAL", "LEMON", "PEACH"];
  const bomRows = flavors.flatMap(sku => [
    [sku, "R1", "2026-01-01", "2026-12-31", 100, "EA", sku === "ORIGINAL" ? 80 : 100, "TEA", 4, "KG", 0],
    [sku, "R1", "2026-01-01", "2026-12-31", 100, "EA", sku === "ORIGINAL" ? 80 : 100, `${sku}-FLAVOR`, 2, "KG", sku === "LEMON" ? 10 : 0],
    [sku, "R1", "2026-01-01", "2026-12-31", 100, "EA", sku === "ORIGINAL" ? 80 : 100, "BOTTLE", 100, "EA", 0],
  ]);
  const mpsRows = flavors.map((sku, index) => [`PLAN-${index + 1}`, sku, "R1", "DEMO-PACKER", "2026-12-07", "DEMO-07", 200, "EA", index === 2 ? "Tentative" : "Firm"]);
  const slotRows = [["DEMO-07", "DEMO-PACKER", "2026-12-07", "America/New_York", "EA", 100, 550, "Confirmed"],
    ["DEMO-08", "DEMO-PACKER", "2026-12-08", "America/New_York", "EA", 100, 550, "Confirmed"]];
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([bomHeaders, ...(example ? bomRows : [])]), "BOM");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([mpsHeaders, ...(example ? mpsRows : [])]), "MPS");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([slotHeaders, ...(example ? slotRows : [])]), "Co-Packer Slots");
  const suppliers = [
    ["TEA", "DEMO-PACKER", "KG", "DEMO-TEA-SUPPLIER", 3, 5, 2, 100],
    ["BOTTLE", "DEMO-PACKER", "EA", "DEMO-PACKAGING-SUPPLIER", 2, 12, 12, 12],
  ];
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([supplierHeaders, ...(example ? suppliers : [])]), "Supplier Terms");
  return XLSX.write(book, { bookType: "xlsx", type: "array" });
}

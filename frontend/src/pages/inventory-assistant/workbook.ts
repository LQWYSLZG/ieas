import * as XLSX from "xlsx";
export type ImportPolicy = "keep" | "exclude" | "strict";
export type Audit = {
 policy: ImportPolicy; candidates:number; accepted:number; excluded:number;
 counts:Record<string,number>;
 issues:{file:string;sheet:string;row:number;reason:string;field?:string;value?:string}[];
 mappings:{file:string;sheet:string;field:string;column:string}[];
 sources:{name:string;sha256:string|null}[];
};
type SourceRow = { file: string; fileIndex: number; sheet: string; row: number };
export type Sale = {
  source?: SourceRow;
  unit?:string; currency?:string;
  item: string;
  qty: number;
  day: number | null;
  invoice: string;
  customer: string;
  location: string;
  price: number | null;
  value: number | null;
};
export type Stock = {
  snapshotDate?: string;
  source?: SourceRow;
  unit?:string; currency?:string;
  item: string;
  qty: number;
  lead: number | null;
  supplier: string;
  location: string;
  cost?: number | null;
  leadStd?: number | null;
  moq?: number | null;
  pack?: number | null;
  capacity?: number | null;
  onOrder?: number | null;
  backorders?: number | null;
  dueDays?: number | null;
};
export type Data = {
  sales: Sale[];
  stock: Stock[];
  names: string;
  skipped: number;
  audit?:Audit; stockAudit?:Audit;
  sourceFiles?: File[];
  practice?: { previous: Data; scope: string };
};
const aliases: Record<string, string> = {
  snapshot:"snapshot date|as of date",
  unit:"uom|unit of measure", currency:"currency|currency code", line:"line id|invoice line id",
  item: "item name|sku|sku name|product|product name|item|description|part number",
  qty: "quantity|qty|units|sales qty|order qty|quantity sold",
  day: "invoice date|date|order date|sale date|transaction date",
  invoice: "invoice number|invoice|invoice no|order id|order number",
  customer: "customer name|customer|client|buyer|client name",
  price: "unit price|price|selling price|sale price",
  value: "revenue|amount|sales|total|total sales",
  location: "warehouse|location|site|store|branch|region",
  stock:
    "current stock|stock|on hand|soh|qty on hand|quantity on hand|available stock|stock level|stock qty|closing stock|inventory",
  lead: "lead time (days)|lead time|lead time days|lt|delivery days",
  supplier: "supplier|supplier name|vendor|vendor name",
  cost: "unit cost|purchase cost|purchase price",
  leadStd: "lead time sd|lead sd|lead time std",
  moq: "moq|minimum order quantity",
  pack: "pack size|order multiple|pack",
  capacity: "supplier capacity|capacity|maximum order quantity",
  onOrder: "on order|inbound quantity|open order quantity",
  backorders: "backorders|backlog",
  dueDays: "inbound due days|due in days",

};
function numeric(v: unknown) {
  const text = String(v ?? "").trim();
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const number = Number(text.replace(/,/g, ""));
  return Number.isFinite(number) && Math.abs(number) <= 1e12 ? number : null;
}
function date(v: unknown, offset: boolean) {
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v, { date1904: offset });
    return d && d.y >= 1990 && d.y <= 2100 ? Date.UTC(d.y, d.m - 1, d.d) / 86400000 : null;
  }
  // ISO only: ambiguous 04/05/2026 is rejected, never silently interpreted.
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const [y, mo, day] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(y, mo - 1, day));
  return y >= 1990 && y <= 2100 && d.getUTCMonth() === mo - 1 && d.getUTCDate() === day ? d.getTime()/86400000 : null;
}
export async function parseFiles(files: File[], policy: ImportPolicy = "keep", allowEmpty = false): Promise<Data> {
  const sales: Sale[] = [],
    stock: Stock[] = [],
    seen = new Set<string>();
  const invoiceItems = new Map<string, Set<string>>();
  let skipped = 0;
  const audit:Audit={policy,candidates:0,accepted:0,excluded:0,counts:{},issues:[],mappings:[],sources:[]};
  const issue=(file:string,sheet:string,row:number,reason:string,field?:string,value?:string)=>{
    audit.counts[reason]=(audit.counts[reason]??0)+1;
    if(audit.issues.length<200)audit.issues.push({file,sheet,row,reason,...(field && {field,value})});
  };
  const lineIds=new Map<string,string>();
  if (files.length > 10 || files.reduce((n,f)=>n+f.size,0)>30*1024*1024) throw Error("Use at most 10 files and 30 MB total per upload.");
  for (const [fileIndex, file] of files.entries()) {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      throw Error(`${file.name}: unsupported file type. Select an Excel (.xlsx or .xls) or CSV file.`);
    }
    if (!file.size) throw Error(`${file.name}: the file is empty.`);
    if (file.size > 20 * 1024 * 1024)
      throw Error("Use a workbook smaller than 20 MB.");
    const bytes=await file.arrayBuffer();
    let sha256:string|null=null;
    if(globalThis.crypto?.subtle)sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
    audit.sources.push({name:file.name,sha256});
    let book: XLSX.WorkBook;
    try {
      book = XLSX.read(bytes, {type: "array", raw: true});
    } catch {
      throw Error(`${file.name}: unable to read the file. Open it in your spreadsheet app and save a new copy as Excel or CSV.`);
    }
    let recognised = false;
    let hasHeaders = false;
    let hasItem = false;
    let hasQuantity = false;
    for (const name of book.SheetNames) {
      const sheet = book.Sheets[name];
      const rangeStart = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r : 0;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        blankrows: true,
      });
      if (!rows.length) continue;
      const headers = rows[0].map((x) => String(x).trim().toLowerCase());
      const cols = Object.fromEntries(
        Object.entries(aliases).map(([key, options]) => [
          key,
          headers.findIndex((h) => options.split("|").includes(h)),
        ]),
      );
      hasHeaders = true;
      hasItem ||= cols.item >= 0;
      hasQuantity ||= cols.qty >= 0 || cols.stock >= 0;
      if (cols.item < 0 || (cols.qty < 0 && cols.stock < 0)) {issue(file.name,name,1,'Unrecognized sheet — not imported');continue;}
      for(const [field,options] of Object.entries(aliases)){
        const matches=headers.filter(h=>options.split('|').includes(h));
        if(matches.length>1)throw Error(`${file.name} / ${name}: multiple columns map to ${field}. Rename or remove the ambiguous column and re-import.`);
        if(cols[field]>=0)audit.mappings.push({file:file.name,sheet:name,field,column:String(rows[0][cols[field]])});
      }
      recognised = true;
      if (rows.length > 100001 || sales.length + rows.length > 200001) throw Error("Use up to 100,000 rows per sheet and 200,000 total demand rows.");
      for (const [index,row] of rows.slice(1).entries()) {
        if(!row.some(v=>String(v??'').trim()))continue;
        const ref = rangeStart + index + 2;
        if(cols.qty>=0)audit.candidates++;
        const note=(reason:string,key?:string)=>issue(file.name,name,ref,reason,
          key ? String(rows[0][cols[key]] ?? key) : undefined,
          key ? String(row[cols[key]] ?? "").slice(0,100) || "(blank)" : undefined);
        const rejectInStrictMode = (reason: string) => {
          if (policy === "strict") throw Error(`${file.name} / ${name} row ${ref}: ${reason} Correct the row and re-import.`);
        };
        const str = (key: string) => String(row[cols[key]] ?? "").trim(),
          num = (key: string) => numeric(row[cols[key]]);
        const item = str("item"),
          qty = num("qty"),
          onHand = num("stock"),
          location = str("location"),
          price = num("price");
        if ((qty===null || qty>0) && ((price !== null && price < 0) || (num("value") !== null && num("value")! < 0)))
          throw Error(file.name + ": negative price or revenue for " + item + ". Separate returns from positive demand history.");
        if (!item) {
          rejectInStrictMode("Item Name is missing.");
          if(cols.qty>=0)skipped++;
          note("Missing item identifier — excluded", "item");
          continue;
        }
        for (const k of ["lead", "cost", "leadStd", "moq", "pack", "capacity", "onOrder", "backorders", "dueDays"]) {
          if (str(k) && (num(k) === null || num(k)! < 0 || (k === "pack" && (num(k)! < 1 || !Number.isInteger(num(k))))))
            throw Error(file.name + ": invalid " + k + " for " + item + ". Use nonnegative numbers; pack sizes must be positive whole numbers.");
        }
        if (cols.stock >= 0 && (onHand === null || onHand < 0)) throw Error(file.name + ": invalid Current Stock for " + item);
        const snapshot = str("snapshot") ? date(row[cols.snapshot], !!book.Workbook?.WBProps?.date1904) : null;
        if (str("snapshot") && snapshot === null) throw Error(`${file.name} / ${name} row ${ref}: Snapshot Date must be an Excel date or YYYY-MM-DD.`);
        if (onHand !== null && onHand >= 0)
          stock.push({
            snapshotDate: snapshot === null ? undefined : new Date(snapshot * 86400000).toISOString().slice(0, 10),
            source: { file: file.name, fileIndex, sheet: name, row: ref },
            item, unit:str("unit").toUpperCase(), currency:str("currency").toUpperCase(),
            qty: onHand,
            location,
            lead: num("lead"),
            supplier: str("supplier"),
            cost:num("cost"),leadStd:num("leadStd"),moq:num("moq"),pack:num("pack"),capacity:num("capacity"),
            onOrder:num("onOrder"),backorders:num("backorders"),dueDays:num("dueDays"),
          });
        if (cols.qty < 0) continue;
        const invoice = str("invoice"),
          key = JSON.stringify([invoice, item, qty, str("day"), str("customer"), location, price, num("value"),str("line"),str("unit"),str("currency")]);
        if(invoice && str('line')){
          const id=JSON.stringify([invoice,str('line'),location]);
          if(lineIds.has(id)&&lineIds.get(id)!==key)throw Error(`${file.name} / ${name} row ${ref}: conflicting invoice Line ID.`);
          lineIds.set(id,key);
        }
        const duplicate=!!invoice&&seen.has(key);
        const day = date(row[cols.day], !!book.Workbook?.WBProps?.date1904);
        if (qty === null || qty <= 0) rejectInStrictMode("Quantity must be a positive number.");
        if (cols.day >= 0 && day === null) rejectInStrictMode("Invoice Date is missing or invalid.");
        if (duplicate) rejectInStrictMode("Duplicate invoice line.");
        if ((str("price") && price === null) || (str("value") && num("value") === null)) {
          rejectInStrictMode("Unit Price or Revenue is not numeric.");
          note("Invalid Unit Price or Revenue — usable values only", str("price") && price === null ? "price" : "value");
        }
        if (qty === null || qty <= 0 || (duplicate && policy==='exclude')) {
          note(qty===null?'Invalid quantity — excluded':qty<=0?'Nonpositive quantity / return — excluded':'Suspected duplicate — excluded by policy', qty === null || qty <= 0 ? 'qty' : 'invoice');
          skipped++;
          continue;
        }
        if (duplicate) note('Suspected duplicate — retained for review', 'invoice');
        if (invoice) {
          const group = JSON.stringify([invoice, item, qty, location]);
          const lines = invoiceItems.get(group) ?? new Set<string>();
          const line = str("line");
          if (!duplicate && lines.size && (!line || lines.has("") || lines.has(line))) {
            note("Similar invoice line — retained for review", "invoice");
          }
          lines.add(line);
          invoiceItems.set(group, lines);
        }
        if (invoice) seen.add(key);
        if(day===null)note('Missing or invalid date — dated analysis blocked','day');
        sales.push({
          source: { file: file.name, fileIndex, sheet: name, row: ref },
          item, unit:str("unit").toUpperCase(),currency:str("currency").toUpperCase(),
          qty,
          day,
          invoice,
          customer: str("customer"),
          location,
          price,
          value: num("value") ?? (price === null ? null : qty * price),
        });
      }
    }
    if (!recognised) {
      const requirements = "Put Item Name and Quantity (demand) or Item Name and Current Stock (stock) together in the first row of a sheet.";
      if (!hasHeaders) throw Error(`${file.name}: no headers found. ${requirements}`);
      if (hasItem && !hasQuantity) throw Error(`${file.name}: missing Quantity or Current Stock. ${requirements}`);
      if (hasQuantity && !hasItem) throw Error(`${file.name}: missing Item Name or SKU. ${requirements}`);
      throw Error(`${file.name}: no demand or stock sheet recognized. ${requirements}`);
    }
  }
  const dated=sales.filter(s=>s.day!==null);
  const earliest=dated.reduce((m,s)=>Math.min(m,s.day!),Infinity),latest=dated.reduce((m,s)=>Math.max(m,s.day!),-Infinity);
  if(latest-earliest>365*20)throw Error("Use demand history spanning no more than 20 years.");
  if (!allowEmpty && !sales.length && !stock.length)
    throw Error("No valid data rows were found. Add an item with positive Quantity or nonnegative Current Stock below the headers.");
  audit.accepted=sales.length;audit.excluded=skipped;
  return { audit, sales, stock, names: files.map((f) => f.name).join(", "), skipped };
}
export type Row = Record<string, string | number | null>;
export function workbookBytes(rows: Row[]): ArrayBuffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), "Results");
  return XLSX.write(book, { type: "array", bookType: "xlsx" });
}

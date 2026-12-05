// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { parseFiles, workbookBytes } from "./workbook";
import { rank, customers, forecast, plan, status } from "./analysis";
import old from "./legacy-baseline.json";
const sample = (name) =>
  new File(
    [readFileSync("public/supply-samples/" + name + ".xlsx")],
    name + ".xlsx",
  );
let data;
beforeAll(async () => {
  data = await parseFiles([
    sample("demand-history"),
    sample("stock-suppliers"),
  ]);
});
it("matches v0.25 sample SKU classifications and cumulative shares", () => {
  expect(data.sales).toHaveLength(10295);
  expect(
    rank(data.sales).map((r) => [r.item, r.total, r.abc, r.xyz, r.pct]),
  ).toEqual(old.items);
});
it("matches v0.25 customer recency, order counts, value and quintiles", () => {
  const rows = customers(data.sales);
  expect(rows).toHaveLength(18);
  for (const [name, days, orders, value, r, f, m] of old.customers)
    expect(rows.find((x) => x.Customer === name)).toMatchObject({
      "Recency (days)": days,
      Orders: orders,
      Revenue: value,
      R: r,
      F: f,
      M: m,
    });
});
it("matches default v0.25 demand-only safety stock, ROP and EOQ", () => {
  const p = plan(data.sales, [], 90, 14, 7, true, 8);
  expect(p.schedule).toHaveLength(0);
  for (const [item, safety, rop, eoq] of old.planning)
    expect(p.review.find((r) => r.Item === item)).toMatchObject({
      "Safety stock": safety,
      "Reorder point": rop,
      EOQ: eoq,
    });
});
it("does not multiply on-hand units across supplier quotes", () => {
  const s = data.stock[0],
    p = plan(data.sales, [s, { ...s, supplier: "Other" }], 90, 14, 7, true, 8);
  expect(p.review.find((x) => x.Item === s.item)["On hand"]).toBe(s.qty);
  expect(p.schedule).toHaveLength(8);
  expect(
    plan(data.sales, [s, { ...s, qty: s.qty + 1 }], 90, 14, 7, true, 8)
      .schedule,
  ).toHaveLength(0);
});
it("propagates orders to receipts only once and groups releases by supplier", () => {
  const p = plan(data.sales, data.stock, 90, 14, 7, true, 8);
  expect(p.schedule.length).toBeGreaterThan(0);
  expect(p.summary.reduce((n, r) => n + r["Order units"], 0)).toBe(
    p.schedule.reduce((n, r) => n + r["Order units"], 0),
  );
});
it("supports quantity-only ABC and short histories", async () => {
  const d = await parseFiles([new File(["Item,Qty\nA,85\nB,15"], "input.csv")]);
  expect(rank(d.sales).map((r) => [r.abc, r.xyz])).toEqual([
    ["B", "—"],
    ["C", "—"],
  ]);
  expect(forecast([5], 3)).toBeNull();
  expect(status([5], 30)).toBe("Insufficient history");
});
it("backtests a forecast before producing monthly estimates", () =>
  expect(forecast([20, 20, 20, 20], 3)).toMatchObject({
    mae: 0,
    units: [20, 20, 20],
  }));
it("exports readable Excel cells and numeric values", () => {
  const rows = [{ Item: "Example", Quantity: 12 }];
  const w = XLSX.read(workbookBytes(rows), { type: "array" });
  expect(XLSX.utils.sheet_to_json(w.Sheets.Results)).toEqual(rows);
});

it("routes CSV demand and legacy XLS stock by their columns", async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["SKU", "Quantity On Hand", "Warehouse", "Supplier", "Lead Time (days)"],
    ["A", 40, "North", "Acme", 7],
  ]), "Export");
  const stock = new File([XLSX.write(book, {type:"array",bookType:"biff8"})], "arbitrary.xls");
  const demand = new File(["Item Name,Quantity,Invoice Date,Warehouse\nA,12,2026-01-15,North"], "arbitrary.csv");
  const mixed = await parseFiles([stock, demand]);
  expect(mixed.sales).toHaveLength(1);
  expect(mixed.sales[0]).toMatchObject({item:"A",qty:12,location:"North"});
  expect(mixed.stock).toHaveLength(1);
  expect(mixed.stock[0]).toMatchObject({item:"A",qty:40,location:"North",supplier:"Acme",lead:7});
  expect((await parseFiles([stock])).sales).toHaveLength(0);
});

it("routes separate sheets of one XLSX and records skipped reference sheets", async () => {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of [
    ["Sheet1", [["Item","Qty"], ["A",3]]],
    ["Sheet2", [["Item","Current Stock"], ["A",9]]],
    ["Reference", [["Code","Description"], ["A","Item A"]]],
  ]) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  }
  const data = await parseFiles([new File([XLSX.write(book,{type:"array",bookType:"xlsx"})],"combined.xlsx")]);
  expect(data.sales.map(row => row.qty)).toEqual([3]);
  expect(data.stock.map(row => row.qty)).toEqual([9]);
  expect(data.audit.issues).toContainEqual(expect.objectContaining({sheet:"Reference",reason:"Unrecognized sheet — not imported"}));
});

it("retains accepted row provenance while ignoring blank spreadsheet rows", async () => {
  const csv = "Item,Quantity,Current Stock\nBolt,5,10\n,,\nNut,2,8";
  const data = await parseFiles([{name:"mixed.csv", size:csv.length, arrayBuffer:async()=>new TextEncoder().encode(csv).buffer}]);
  expect(data.sales[1].source).toMatchObject({file:"mixed.csv",fileIndex:0,row:4});
  expect(data.stock[0].source).toMatchObject({file:"mixed.csv",fileIndex:0,row:2});
});

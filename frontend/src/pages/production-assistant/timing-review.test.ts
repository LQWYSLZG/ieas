import { describe, it, expect } from "vitest";
import { productionWorkbook, readProductionWorkbook } from "./workbook";
import { lotTemplate, readLotWorkbook } from "../inventory-assistant/lots";
import { compareTiming, timingLots } from "./timing-review";

function fixture() {
  const plan = readProductionWorkbook(productionWorkbook(true));
  const stock = readLotWorkbook(lotTemplate(true), "lots.xlsx");
  const lot = timingLots(stock).find(row => row.id === "TEA-EARLY")!;
  return {plan,stock,lot};
}

describe("lot timing review", () => {
  it("allows use on the expiry date, reallocates across batches and keeps source orders intact", () => {
    const {plan,stock,lot} = fixture();
    const original = structuredClone(plan);
    const result = compareTiming(plan,stock,[
      {order:"PLAN-1",slot:"DEMO-08",sku:"ORIGINAL",revision:"R1",quantity:200},
      {order:"PLAN-2",slot:"DEMO-08",sku:"LEMON",revision:"R1",quantity:200},
    ],lot);
    expect(result.originalLot).toMatchObject({used:6,remaining:0});
    expect(result.proposedLot).toMatchObject({used:0,remaining:6});
    expect(result.candidate.ledger.filter(r=>r.component==="TEA").every(r=>r.fromReceipts>0)).toBe(true);
    expect(plan).toEqual(original);
  });

  it("exposes the downstream shortage when an earlier batch consumes more tea", () => {
    const {plan,stock,lot} = fixture();
    const result = compareTiming(plan,stock,[{order:"PLAN-1",slot:"DEMO-07",sku:"ORIGINAL",revision:"R1",quantity:300}],lot);
    const tea = (rows:typeof result.baseline.ledger) => rows.find(row=>row.order==="PLAN-2" && row.component==="TEA");
    expect(tea(result.baseline.ledger)?.shortage).toBe(3);
    expect(tea(result.candidate.ledger)?.shortage).toBe(8);
  });

  it("rejects infeasible quantity, a missing revision and an overbooked slot", () => {
    const {plan,stock,lot} = fixture();
    const change = {order:"PLAN-1",slot:"DEMO-07",sku:"ORIGINAL",revision:"R1",quantity:200};
    expect(()=>compareTiming(plan,stock,[{...change,quantity:0}],lot)).toThrow(/positive/);
    expect(()=>compareTiming(plan,stock,[{...change,revision:"R9"}],lot)).toThrow(/revision missing/);
    expect(()=>compareTiming(plan,stock,[{...change,quantity:400}],lot)).toThrow(/overbook/);
  });
});

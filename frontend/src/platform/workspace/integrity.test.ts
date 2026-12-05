import { describe, expect, it } from 'vitest';
import { planningFindings, reconcileStock, aggregatePlanningFindings } from './integrity';
import { lotTemplate, readLotWorkbook } from '../../pages/inventory-assistant/lots';
import { productionWorkbook, readProductionWorkbook } from '../../pages/production-assistant/workbook';
import { planMaterials } from '../../pages/production-assistant/mrp';
import { emptyData } from '../../pages/inventory-assistant/shared-data';
const lots = () => readLotWorkbook(lotTemplate(true), 'lots.xlsx');
const plan = () => readProductionWorkbook(productionWorkbook(true));
const stock = (quantity = 46) => ({ ...emptyData, stock: [{ item: 'TEA', location: 'DEMO-PACKER', unit: 'KG',
  qty: quantity, snapshotDate: '2026-12-01', lead: null, supplier: '' }] });

describe('shared stock and planning integrity', () => {
  it('reconciles physical on-hand including holds and reservations without adding the summary to supply', () => {
    const snapshot = lots();
    expect(reconcileStock(snapshot, stock())).toEqual([]);
    expect(reconcileStock(snapshot, stock(92))[0].Issue).toContain('differs');
    expect(reconcileStock(snapshot, { ...emptyData, stock: [] })).toEqual([]);
    expect(planMaterials(plan(), snapshot).ledger.find(row => row.component === 'TEA')?.fromLots).toBe(10);
  });
  it('requires exact snapshot, location, unit and unique summary identity for overlap', () => {
    const base = stock();
    for (const change of [{ snapshotDate: undefined }, { snapshotDate: '2026-12-02' }, { unit: '' }, { unit: 'G' }, { item: 'tea' }, { location: 'demo-packer' }]) {
      expect(reconcileStock(lots(), { stock: [{ ...base.stock[0], ...change }] })).toHaveLength(1);
    }
    expect(reconcileStock(lots(), { stock: [...base.stock, ...base.stock] })[0].Issue).toContain('Multiple');
    expect(reconcileStock(lots(), { stock: [{ ...base.stock[0], item: 'FINISHED-BOTTLE' }] })).toEqual([]);
  });
  it('blocks near ID matches and unit/site mismatches without inferring conversions or transfers', () => {
    const model = plan();
    for (const patch of [{ sku: 'tea' }, { unit: 'G' }, { location: 'OTHER' }]) {
      const snapshot = lots();
      snapshot.lots = snapshot.lots.map(row => row.sku === 'TEA' ? { ...row, ...patch } : row);
      snapshot.receipts = snapshot.receipts.map(row => row.sku === 'TEA' ? { ...row, ...patch } : row);
      expect(planningFindings(model, snapshot)).toHaveLength(1);
      expect(() => planMaterials(model, snapshot)).toThrow();
    }
  });
  it('does not invent stock for missing components, sum incompatible units, or change source balances', () => {
    const snapshot = lots(), model = plan();
    snapshot.lots.push({ ...snapshot.lots[0], id: 'GRAMS', unit: 'G', onHand: 1000, reserved: 0 });
    const original = JSON.stringify(snapshot);
    expect(planningFindings(model, snapshot)).toEqual([]);
    const result = planMaterials(model, snapshot);
    expect(result.ledger.filter(row => row.component === 'TEA').reduce((n, row) => n + row.fromLots, 0)).toBe(12);
    expect(JSON.stringify(snapshot)).toBe(original);
    expect(planningFindings(model, { ...snapshot, lots: [], receipts: [] })).toEqual([]);
  });
  it('prevents aggregate replenishment using balances with reserved or blocked lots', () => {
    expect(aggregatePlanningFindings(lots(), stock()).some(row => row.Issue.includes('restrictions'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readPlanningFiles } from './planning-batch';
import { lotTemplate } from '../../pages/inventory-assistant/lots';
import { productionWorkbook } from '../../pages/production-assistant/workbook';
import { createWorkspaceStore } from '../workspace/store';
const input = (bytes: ArrayBuffer, name: string) => ({ bytes, file: new File([bytes], name) });
describe('atomic planning file imports', () => {
  it('reads production and lots together and publishes one immutable batch notification', () => {
    const files = readPlanningFiles([input(productionWorkbook(true), 'production.xlsx'), input(lotTemplate(true), 'lots.xlsx')]);
    const store = createWorkspaceStore(); let notifications = 0;
    store.subscribe(() => notifications++); store.publishBatch(files);
    expect(store.list().map(row => row.kind)).toEqual(['production', 'inventory-lots']);
    expect(notifications).toBe(1);
    expect(Object.isFrozen(store.list()[1].data)).toBe(true);
    expect(store.list()[0].version).toBe(store.list()[1].version);
    const before = store.list();
    expect(() => store.publishBatch([...files, files[0]])).toThrow('one current source');
    expect(store.list()).toBe(before);
  });
  it('supports one combined workbook while preserving dataset types', () => {
    const book = XLSX.read(productionWorkbook(true)), lots = XLSX.read(lotTemplate(true));
    for (const sheet of lots.SheetNames) XLSX.utils.book_append_sheet(book, lots.Sheets[sheet], sheet);
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    expect(readPlanningFiles([input(bytes, 'combined.xlsx')]).map(row => row.kind)).toEqual(['production', 'inventory-lots']);
  });
  it('rejects duplicate source types, demand CSV, invalid lots and partial failed batches', () => {
    expect(() => readPlanningFiles([input(lotTemplate(true), 'a.xlsx'), input(lotTemplate(true), 'b.xlsx')])).toThrow('same dataset');
    expect(() => readPlanningFiles([input(new TextEncoder().encode('Item Name,Quantity\nA,2').buffer, 'demand.csv')])).toThrow('Snapshot Date');
    const store = createWorkspaceStore();
    store.publishBatch(readPlanningFiles([input(lotTemplate(true), 'original.xlsx')]));
    const before = store.list();
    expect(() => store.publishBatch(readPlanningFiles([input(productionWorkbook(true), 'plan.xlsx'), input(lotTemplate(), 'invalid.xlsx')]))).toThrow('at least one lot');
    expect(store.list()).toBe(before);
  });
});

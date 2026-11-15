// @vitest-environment node
import {it,expect} from 'vitest';
import {parseFiles} from './workbook';
import {analysisReadiness, readiness} from './readiness';
const file=(text:string)=>new File([text],'fixture.csv');
it('reconciles exclusions and preserves source row numbers across blanks',async()=>{
 const d=await parseFiles([file('Item,Quantity,Invoice Date\nA,2,2026-01-01\n\nA,-1,2026-01-02\n,3,2026-01-03\nA,bad,2026-01-04')]);
 expect(d.audit?.candidates).toBe(4);expect(d.audit?.accepted).toBe(1);expect(d.audit?.excluded).toBe(3);
 expect(d.audit?.issues[0].row).toBe(4);
});
it('retains duplicates by default and excludes only under explicit policy',async()=>{
 const f=file('Item,Quantity,Invoice Number\nA,2,I\nA,2,I');
 expect((await parseFiles([f])).sales).toHaveLength(2);
 const d=await parseFiles([f],'exclude');expect(d.sales).toHaveLength(1);expect(d.audit?.excluded).toBe(1);
});
it('preserves distinct line IDs and rejects contradictory IDs',async()=>{
 expect((await parseFiles([file('Item,Quantity,Invoice Number,Line ID\nA,2,I,1\nA,2,I,2')],'exclude')).sales).toHaveLength(2);
 await expect(parseFiles([file('Item,Quantity,Invoice Number,Line ID\nA,2,I,1\nA,3,I,1')])).rejects.toThrow('conflicting');
});
it('rejects ambiguous column mapping',async()=>{await expect(parseFiles([file('Item,Qty,Quantity\nA,2,3')])).rejects.toThrow('multiple columns');});
it('blocks conflicting units but never infers conversions',async()=>{
 const d=await parseFiles([file('Item,Quantity,UOM\nA,2,EA\nA,3,KG')]);expect(readiness(d).gates.quantity).toBe(false);expect(d.sales[1].qty).toBe(3);
});
it('mixed currency blocks money but allows quantity',async()=>{
 const d=await parseFiles([file('Item,Quantity,Currency\nA,2,USD\nB,3,EUR')]);expect(readiness(d).gates.revenue).toBe(false);expect(readiness(d).gates.quantity).toBe(true);
});
it('invalid dates block dated calculations but not quantity',async()=>{
 const d=await parseFiles([file('Item,Quantity,Date\nA,2,2026-02-30')]);expect(readiness(d).gates.forecast).toBe(false);expect(readiness(d).gates.quantity).toBe(true);
});
it('matches exact SKU and warehouse without treating missing stock as zero',async()=>{
 const d=await parseFiles([file('Item,Quantity,Warehouse\nA,2,W1'),file('Item,Current Stock,Warehouse\nA,5,W2')]);expect(readiness(d).coverage[0].Status).toBe('Missing balance');
});
it('flags inconsistent repeated stock snapshots',async()=>{
 const d=await parseFiles([file('Item,Quantity,Warehouse\nA,2,W1'),file('Item,Current Stock,Warehouse\nA,5,W1\nA,6,W1')]);expect(readiness(d).coverage[0].Status).toBe('Conflicting balances');
});
it('records mapping and source fingerprint',async()=>{
 const d=await parseFiles([file('SKU,Qty\nA,2')]);expect(d.audit?.mappings.some(m=>m.field==='item'&&m.column==='SKU')).toBe(true);expect(d.audit?.sources[0].sha256).toMatch(/^[a-f0-9]{64}$/);
});
it('limits issue examples but preserves exact reason counts',async()=>{
 const d=await parseFiles([file('Item,Qty\n'+Array(250).fill('A,2').join('\n'))]);expect(d.audit?.issues).toHaveLength(200);expect(Object.values(d.audit!.counts)[0]).toBe(250);
});

it('explains unsupported types and which required headers are missing', async () => {
 await expect(parseFiles([new File(['Item,Qty\nA,2'], 'notes.txt')])).rejects.toThrow('notes.txt: unsupported file type');
 await expect(parseFiles([new File([], 'empty.csv')])).rejects.toThrow('empty.csv: the file is empty');
 await expect(parseFiles([file('Quantity,Warehouse\n2,Main')])).rejects.toThrow('missing Item Name or SKU');
 await expect(parseFiles([file('Item,Warehouse\nA,Main')])).rejects.toThrow('missing Quantity or Current Stock');
 await expect(parseFiles([file('Item,Quantity\nA,invalid')])).rejects.toThrow('No valid data rows');
});

it('flags similar legacy repeats without removing them and rejects bad rows in strict mode', async () => {
 const similar = file('Item,Quantity,Invoice Number,Unit Price\nA,2,I,4\nA,2,I,5');
 const result = await parseFiles([similar], 'exclude');
 expect(result.sales).toHaveLength(2);
 expect(result.audit?.issues).toContainEqual(expect.objectContaining({row:3,reason:'Similar invoice line — retained for review'}));
 await expect(parseFiles([file('Item,Quantity\nA,"1,2"')], 'strict')).rejects.toThrow('row 2: Quantity must be a positive number');
 await expect(parseFiles([file('Item,Quantity,Invoice Date\nA,2,bad')], 'strict')).rejects.toThrow('row 2: Invoice Date is missing or invalid');
});

it('reports tool prerequisites without treating missing values as usable coverage', async () => {
 const data = await parseFiles([file('Item,Quantity,Invoice Date,Customer Name\nA,2,2026-01-15,Acme\nB,3,2026-01-16,')]);
 const byTool = Object.fromEntries(analysisReadiness(data, readiness(data)).map(row => [String(row.Analysis), row.Status]));
 expect(byTool).toMatchObject({
   'Quantity ranking': 'Available',
   'Revenue ranking': 'Blocked',
   'Customer segmentation': 'Partial',
   'Replenishment': 'Demand Analysis Only',
 });
 const stockOnly = await parseFiles([file('Item,Current Stock\nA,12')]);
 expect(analysisReadiness(stockOnly, readiness(stockOnly)).every(row => row.Status === 'Blocked')).toBe(true);
});

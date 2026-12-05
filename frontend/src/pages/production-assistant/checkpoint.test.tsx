import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { workspace } from '../../platform/workspace/store';
import ProductionWorkspace from './ProductionWorkspace';
import FeasibilityStudio from './FeasibilityStudio';
import { productionPlanId } from './planning';
import { productionWorkbook, readProductionWorkbook } from './workbook';
import { lotImportId, lotTemplate, readLotWorkbook, evaluateLots } from '../inventory-assistant/lots';
import { emptyData } from '../inventory-assistant/shared-data';
import { planMaterials } from './mrp';
const plan = () => ({ ...readProductionWorkbook(productionWorkbook(true)), sourceFiles: [new File(['p'], 'plan.xlsx')] });
const lots = () => ({ ...readLotWorkbook(lotTemplate(true), 'lots.xlsx'), sourceFiles: [new File(['l'], 'lots.xlsx')] });
afterEach(() => { cleanup(); workspace.clear(); vi.unstubAllGlobals(); });
function setup() {
  const production = plan(), stock = lots();
  workspace.publish(productionPlanId, 'production', 'Production Plan', production);
  workspace.publish(lotImportId, 'inventory-lots', 'Materials & Lots', stock);
  const ref = workspace.list().find(row => row.id === productionPlanId)!;
  render(<MemoryRouter><FeasibilityStudio plan={{ data: production, version: ref.version }} /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Inventory Snapshot'), { target: { value: JSON.stringify([lotImportId, workspace.list()[1].version]) } });
  fireEvent.click(screen.getByRole('button', { name: 'Run Feasibility' }));
}
describe('Production Planning data workflow', () => {
  it('defaults to Data Management, offers separate analysis navigation and confirms scoped reset', () => {
    workspace.publish(productionPlanId, 'production', 'Production Plan', plan());
    workspace.publish(lotImportId, 'inventory-lots', 'Materials & Lots', lots());
    workspace.publish('inventory-import', 'inventory', 'Finished Goods', emptyData);
    render(<MemoryRouter><ProductionWorkspace /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: 'Data Management' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Material Planning' })).toHaveAttribute('href', '/?view=mrp');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Production Planning' }));
    expect(workspace.list()).toHaveLength(3);
    expect(screen.getByRole('dialog', { name: 'Reset Production Planning?' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(workspace.list()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Reset Production Planning' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset App' }));
    expect(workspace.list().map(row => row.kind)).toEqual(['inventory']);
    expect(screen.getByRole('status')).toHaveTextContent('Production Planning has been reset successfully!');
  });
  it('keeps a planned use date across tools and app remounts, and resets it for a replacement snapshot', () => {
    const stock = lots();
    workspace.publish(lotImportId, 'inventory-lots', 'Materials & Lots', stock);
    const open = () => render(<MemoryRouter initialEntries={['/?view=materials-lots']}><ProductionWorkspace /></MemoryRouter>);
    const view = open();
    const date = '2030-09-17';
    fireEvent.change(screen.getByLabelText('Planned Use Date'), {target:{value:date}});
    fireEvent.click(screen.getByRole('link',{name:'Data Management'}));
    fireEvent.click(screen.getByRole('link',{name:'Material Lots'}));
    expect(screen.getByLabelText('Planned Use Date')).toHaveValue(date);
    view.unmount();
    open();
    expect(screen.getByLabelText('Planned Use Date')).toHaveValue(date);
    act(() => workspace.publish(lotImportId, 'inventory-lots', 'Revised Lots', lots()));
    expect(screen.getByLabelText('Planned Use Date')).toHaveValue(stock.snapshotDate);
  });
  it('shows tables with the actual workbook headers and keeps examples last', () => {
    render(<MemoryRouter><ProductionWorkspace /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'HELP' }));
    const books = [XLSX.read(productionWorkbook()), XLSX.read(lotTemplate())];
    for (const book of books) {
      for (const name of book.SheetNames) {
        const title = ['Receipts','Supplier Terms'].includes(name) ? name+' (Optional)' : name;
        const table = screen.getByRole('table', {name:title});
        expect(Array.from(table.querySelectorAll('thead th'), el => el.textContent)).toEqual(['Column','Use','Notes']);
        const columns = Array.from(table.querySelectorAll('tbody th'), el => el.textContent);
        const [actual] = XLSX.utils.sheet_to_json<string[]>(book.Sheets[name], {header:1});
        expect(columns).toEqual(expect.arrayContaining(actual));
      }
    }
    expect(screen.getAllByRole('heading', {level:3}).slice(-1)[0]).toHaveTextContent('Example Datasets');
    fireEvent.change(screen.getByRole('combobox', {name:'Example dataset'}), {target:{value:'basic'}});
    expect(screen.getByRole('link', {name:'Download Matching Lot Example'})).toHaveAttribute('download');
  });
  it('withdraws old exports when overlapping stock changes, blocks a conflicting balance, then permits corrected data', () => {
    setup();
    expect(screen.getByRole('link', { name: 'Export Feasibility Report' })).toBeInTheDocument();
    const summary = { ...emptyData, stock: [{ item: 'TEA', location: 'DEMO-PACKER', unit: 'KG', qty: 999,
      snapshotDate: '2026-12-01', lead: null, supplier: '' }] };
    act(() => workspace.publish('inventory-import', 'inventory', 'Summary', summary));
    expect(screen.queryByRole('link', { name: 'Export Feasibility Report' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('shared data findings');
    act(() => workspace.publish('inventory-import', 'inventory', 'Summary', { ...summary, stock: [{ ...summary.stock[0], qty: 46 }] }));
    expect(screen.queryByRole('link', { name: 'Export Feasibility Report' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Run Feasibility' }));
    expect(screen.getByRole('link', { name: 'Export Feasibility Report' })).toBeInTheDocument();
  });
  it('invalidates results after a QC status change without inventing available stock', () => {
    setup();
    const replacement = lots(); replacement.lots = replacement.lots.map(row => ({ ...row, qc: 'hold' as const }));
    act(() => workspace.publish(lotImportId, 'inventory-lots', 'Held Lots', replacement));
    expect(screen.queryByRole('link', { name: 'Export Feasibility Report' })).not.toBeInTheDocument();
    expect(planMaterials(plan(), replacement).ledger.every(row => row.fromLots === 0)).toBe(true);
  });
  it('supports explicitly non-expiring material and rejects contradictory expiry instructions', () => {
    const book = XLSX.read(lotTemplate(true));
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Lots, { header: 1 });
    rows[7][7] = ''; rows[7][9] = 'No';
    book.Sheets.Lots = XLSX.utils.aoa_to_sheet(rows);
    const parsed = readLotWorkbook(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), 'lots.xlsx');
    expect(evaluateLots(parsed, '2027-01-01').find(row => row.sku === 'BOTTLE')?.available).toBe(430);
    expect(planMaterials(plan(), parsed).ledger.find(row => row.component === 'BOTTLE')?.fromLots).toBe(250);
    rows[7][7] = '2026-12-31'; book.Sheets.Lots = XLSX.utils.aoa_to_sheet(rows);
    expect(() => readLotWorkbook(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), 'lots.xlsx')).toThrow('non-expiring');
  });
});

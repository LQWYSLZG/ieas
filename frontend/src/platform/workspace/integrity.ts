import type { LotImport } from '../../pages/inventory-assistant/lots';
import { evaluateLots } from '../../pages/inventory-assistant/lots';
import type { Data } from '../../pages/inventory-assistant/workbook';
import type { ProductionPlan } from '../../pages/production-assistant/planning';

export type IntegrityFinding = { Item: string; Location: string; Issue: string; Action: string };
const key = (item: string, site: string, unit: string) => JSON.stringify([item, site, unit]);
const normalized = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en-US');

// Matching never uses display names, fuzzy spelling, implicit transfers or inferred conversions.
export function planningFindings(plan: ProductionPlan, stock: LotImport): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const seen = new Set<string>();
  const supply = [...stock.lots, ...stock.receipts];
  const items = new Set(supply.map(row => row.sku));
  const normalizedItems = new Set(supply.map(row => normalized(row.sku)));
  const bySite = new Map<string, Set<string>>();
  for (const row of supply) {
    const id = JSON.stringify([row.sku, row.location]);
    const units = bySite.get(id) ?? new Set<string>(); units.add(row.unit); bySite.set(id, units);
  }
  for (const order of plan.schedule.filter(row => row.status === 'firm')) {
    const bom = plan.boms.find(row => row.sku === order.sku && row.revision === order.revision);
    for (const component of bom?.components ?? []) {
      const identity = key(component.id, order.site, component.unit);
      if (seen.has(identity)) continue;
      seen.add(identity);
      const exactItem = items.has(component.id);
      const sameSite = bySite.get(JSON.stringify([component.id, order.site]));
      let issue = '', action = '';
      if (!exactItem && normalizedItems.has(normalized(component.id))) {
        issue = 'Item ID differs in case or character form'; action = 'Use the same exact item ID in the BOM and stock files.';
      } else if (exactItem && !sameSite) {
        issue = 'Stock exists only at another location'; action = 'Provide stock or receipts at this site, or review a transfer separately.';
      } else if (sameSite && !sameSite.has(component.unit)) {
        issue = `Unit mismatch: BOM ${component.unit}; supply ${[...sameSite].join(', ')}`;
        action = 'Convert verified source quantities to one declared unit and re-import. No conversion is assumed.';

      }
      if (issue) findings.push({ Item: component.id, Location: order.site, Issue: issue, Action: action });
    }
  }
  return findings;
}

// A stock summary is a control total, never an additional pool of physical supply.
export function reconcileStock(stock: LotImport, inventory?: Pick<Data, 'stock'>): IntegrityFinding[] {
  if (!inventory) return [];
  const groups = new Map<string, typeof stock.lots>();
  for (const lot of stock.lots) {
    const id = key(lot.sku, lot.location, lot.unit);
    const rows = groups.get(id) ?? []; rows.push(lot); groups.set(id, rows);
  }
  const summaries = new Map<string, typeof inventory.stock>();
  for (const row of inventory.stock) {
    const id = JSON.stringify([normalized(row.item), normalized(row.location)]);
    const rows = summaries.get(id) ?? []; rows.push(row); summaries.set(id, rows);
  }
  const findings: IntegrityFinding[] = [];
  for (const [identity, lots] of groups) {
    const first = lots[0];
    const candidates = summaries.get(JSON.stringify([normalized(first.sku), normalized(first.location)])) ?? [];
    if (!candidates.length) continue;
    const exact = candidates.filter(row => key(row.item, row.location, row.unit ?? '') === identity);
    let issue = '';
    if (exact.length !== candidates.length) issue = 'Stock summary and lots have conflicting IDs, locations or units';
    else if (exact.length !== 1) issue = 'Multiple stock summary rows overlap these lots';
    else if (!exact[0].snapshotDate) issue = 'Overlapping stock summary has no Snapshot Date';
    else if (exact[0].snapshotDate !== stock.snapshotDate) issue = 'Stock summary and lot snapshot dates differ';
    else {
      const total = lots.reduce((sum, row) => sum + Math.round(row.onHand * 1000), 0);
      const summary = exact[0].qty * 1000;
      if (!Number.isSafeInteger(total) || Math.abs(summary - Math.round(summary)) > 0.00001 || Math.round(summary) !== total)
        issue = `Stock summary quantity ${exact[0].qty} differs from lot on-hand total ${total / 1000}`;
    }
    if (issue) {
      // Block the actual inventory records even when a lot differs in case or unit.
      const affected = new Map(candidates.map(row=>[JSON.stringify([row.item,row.location]),row]));
      for (const row of affected.values()) findings.push({Item:row.item, Location:row.location, Issue:issue,
        Action:'Correct the source balances, units and snapshot date, or remove the superseded import. Stock summaries are never added to lots.'});
    }
  }
  return findings;
}

export function aggregatePlanningFindings(stock: LotImport, inventory: Pick<Data, 'stock'>): IntegrityFinding[] {
  const findings = reconcileStock(stock, inventory);
  const summaryKeys = new Set(inventory.stock.map(row => JSON.stringify([row.item, row.location])));
  const restricted = evaluateLots(stock, stock.snapshotDate).filter(lot => lot.available !== lot.onHand &&
    summaryKeys.has(JSON.stringify([lot.sku, lot.location])));
  for (const lot of restricted) findings.push({ Item: lot.sku, Location: lot.location,
    Issue: `Lot ${lot.id} has reservations or eligibility restrictions`,
    Action: 'Open Material Planning to check individual lots. Aggregate replenishment does not model expiry, QC holds or reservations.' });
  return findings;
}

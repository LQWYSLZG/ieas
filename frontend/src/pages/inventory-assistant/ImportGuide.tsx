import { RequirementsTable } from "../../components/ImportHelp";
import { asset } from "../../lib/asset";

const demandFields = [
  ["Item Name", "Required", "SKU or item identifier"],
  ["Quantity", "Required", "Positive quantity per transaction"],
  ["Invoice Date", "Dated analysis", "Excel date or YYYY-MM-DD"],
  ["Customer Name", "Customer analysis", "Customer identifier"],
  ["Revenue or Unit Price", "Value analysis", "Sales revenue or price per unit"],
  ["Invoice Number / Line ID", "Optional", "Order counts and duplicate review"],
  ["Warehouse / Location", "Optional", "Match the location in stock records"],
  ["UOM / Currency", "Optional", "Use consistent units per SKU and a common currency"],
];

const stockFields = [
  ["Snapshot Date", "Stock reconciliation", "Excel date or YYYY-MM-DD; match the lot snapshot"],
  ["Item Name", "Required", "Match the item in demand history"],
  ["Current Stock", "Required", "Nonnegative quantity on hand"],
  ["Warehouse / Location", "Optional", "Match the location in demand history"],
  ["Supplier / Lead Time (days)", "Optional", "Supplier name and lead time in days"],
  ["Unit Cost", "Cost planning", "Purchase cost per unit"],
  ["MOQ / Pack Size / Supplier Capacity", "Optional", "Supplier order constraints"],
  ["Lead Time SD / On Order / Backorders / Inbound Due Days", "Optional", "Advanced replenishment inputs"],
];

export function ImportGuide() {
  return (
    <>
      <p>Use one header row per sheet. Select demand and stock files together, or put them on separate sheets in one workbook. The app identifies each by its columns.</p>
      <RequirementsTable title="Demand History" fields={demandFields} action={<a href={asset("/supply-samples/demand-template.csv")} download>Download Demand Template</a>} />
      <RequirementsTable title="Stock Balances" fields={stockFields} action={<a href={asset("/supply-samples/input-guide.csv")} download>Download Stock Example</a>} />
      <p className="sc-muted">Up to 10 active files and 30 MB total, with a 20 MB limit per file.</p>
    </>
  );
}

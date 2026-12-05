import type { MouseEvent } from "react";
import { RequirementsTable } from "../../components/ImportHelp";
import { lotTemplate } from "../inventory-assistant/lots";
import { productionWorkbook } from "./workbook";

const sheets = [
  { title: "BOM", fields: [
    ["Finished SKU", "Required", "Product made by this recipe."],
    ["Revision", "Required", "Recipe version used by the scheduled order."],
    ["Effective From", "Required", "First date this revision applies."],
    ["Effective Through", "End date", "Leave the cell blank for an open-ended revision."],
    ["Batch Output", "Required", "Positive output quantity used as the recipe basis."],
    ["Output Unit", "Required", "Unit of the finished product."],
    ["Yield %", "Required", "Expected usable output percentage, greater than zero and at most 100."],
    ["Component ID", "Required", "One direct component per row and per recipe revision."],
    ["Component Quantity", "Required", "Positive amount needed for the batch output."],
    ["Component Unit", "Required", "Unit used for this component in stock and receipts."],
    ["Scrap Allowance %", "Scrap", "Enter 0–100. A blank cell uses zero."],
    ["Component Supply", "Optional column", "Enter Stocked if a component with its own recipe is supplied independently from inventory."],
  ] },
  { title: "MPS", fields: [
    ["Order ID", "Required", "Unique production order."],
    ["Finished SKU", "Required", "Product to make."],
    ["Revision", "Required", "BOM version for this order."],
    ["Site", "Required", "Site where the batch will run."],
    ["Production Date", "Required", "Local date scheduled for production."],
    ["Slot ID", "Required", "Capacity slot assigned to the order."],
    ["Quantity", "Required", "Positive planned output."],
    ["Unit", "Required", "Finished-product unit."],
    ["Status", "Required", "Firm or Tentative."],
    ["Delivery Destination", "Optional column", "Receiving location. Supply Transit Days with it."],
    ["Transit Days", "Optional column", "Whole days from production to delivery, including zero for same-day delivery."],
  ] },
  { title: "Co-Packer Slots", fields: [
    ["Slot ID", "Required", "Unique capacity slot."],
    ["Site", "Required", "Use one aggregate slot per site and date."],
    ["Production Date", "Required", "Local date for the slot."],
    ["Time Zone", "Required", "IANA time zone, such as America/New_York."],
    ["Unit", "Required", "Output unit for capacity and batch size."],
    ["Minimum Batch", "Required", "Smallest batch quantity. Zero is allowed."],
    ["Capacity", "Required", "Maximum output. Zero is allowed for an unavailable slot."],
    ["Status", "Required", "Confirmed, Tentative or Unavailable."],
  ] },
  { title: "Supplier Terms (Optional)", fields: [
    ["Component ID", "Required", "Material purchased."], ["Site", "Required", "Receiving site."],
    ["Unit", "Required", "Order unit. Use one supplier per component, site and unit."],
    ["Supplier", "Required", "Supplier name."], ["Lead Days", "Required", "Whole calendar days from order to receipt."],
    ["Minimum Order", "Required", "Smallest order quantity."], ["Pack Multiple", "Required", "Positive purchase increment."],
    ["Capacity Per Delivery", "Required", "Maximum quantity per delivery."],
  ] },
  { title: "Lots", fields: [
    ["Snapshot Date", "Required", "Use the same balance date for all lots."],
    ["SKU", "Required", "Material or item identifier."], ["Location", "Required", "Site holding the lot."],
    ["Lot ID", "Required", "Unique for this item at this location."], ["Unit", "Required", "Stock unit."],
    ["On Hand", "Required", "Physical quantity, including reserved stock."],
    ["Reserved", "Reservations", "Blank uses zero. Cannot exceed On Hand."],
    ["Use By", "Expiry check", "Last usable date. Leave blank for a verified non-expiring lot."],
    ["QC Status", "Release check", "Released, Hold, Pending, Rejected or Unknown. Blank is Unknown."],
    ["Expiry Required", "Optional column", "Defaults to Yes. Enter No only for a non-expiring lot with a blank Use By."],
  ] },
  { title: "Receipts (Optional)", fields: [
    ["Receipt ID", "Required", "Unique for each delivery or partial receipt."],
    ["SKU", "Required", "Incoming item."], ["Location", "Required", "Receiving site."],
    ["Unit", "Required", "Unit used for the receipt."], ["Quantity", "Required", "Positive incoming quantity."],
    ["Expected Date", "Required", "Date the material is expected at the site."],
    ["Status", "Required", "Confirmed or Tentative."],
  ] },
] as const;

export function WorkbookLink({ name, generate, children }: { name: string; generate: () => ArrayBuffer; children: string }) {
  function download(event: MouseEvent<HTMLAnchorElement>) {
    const url = URL.createObjectURL(new Blob([generate()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    event.currentTarget.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return <a href="#" download={name} onClick={download}>{children}</a>;
}

export function PlanningGuide() {
  return <>
    <p>For a production plan, include BOM, MPS and Co-Packer Slots. For lot balances, use the Lots sheet or a lot CSV. You can combine both in one Excel workbook.</p>
    <p>Include every column shown unless marked optional. For dates, use Excel dates or YYYY-MM-DD.</p>
    {sheets.map(sheet => <RequirementsTable key={sheet.title} {...sheet} action={
      sheet.title === "BOM" ? <WorkbookLink name="FORGEYI-Production-Template.xlsx" generate={productionWorkbook}>Download Production Template</WorkbookLink>
      : sheet.title === "Lots" ? <WorkbookLink name="FORGEYI-Lots-Template.xlsx" generate={lotTemplate}>Download Lot Template</WorkbookLink>
      : undefined
    } />)}
  </>;
}

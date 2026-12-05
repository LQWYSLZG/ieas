import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./term-help.css";

const definitions: Record<string, string> = {
  "Data Management": "Import source files and check which analyses the available data supports.",
  "Forecast Model Evaluation": "Compare models using historical months, then check the chosen model on a separate test period.",
  "Safety Stock Allocation": "Distribute buffer stock across items for the selected fill-rate target and holding costs.",
  "Eligibility": "Whether a lot meets the release, reservation and expiry conditions at the selected site and date.",
  "Inventory Snapshot": "A dated version of the lot balances and expected receipts used for material planning.",
  "Recovery Option": "Test the baseline, an earlier receipt, or moving a firm order to another slot.",
  "QC Status": "Quality control disposition. Only released material can be allocated from a lot.",
  "Snapshot Date": "Date on which the uploaded inventory quantities were measured.",
  "Gross": "Quantity the batch needs before subtracting eligible lots or receipts.",
  "Projected Shortage": "Required quantity remaining after eligible lots and on-time confirmed receipts are allocated.",
  "Firm Order": "A committed production order evaluated against materials and confirmed capacity.",
  "Order Multiple": "Purchase quantity must be a whole multiple of this pack size.",
  "Planning Horizon": "Number of days from the inventory snapshot to the end of the stock projection.",
  "ABC": "Ranks items by their share of total quantity or revenue. A covers the first 80%, B the next 15%, and C the rest. The item that crosses a cutoff stays in the earlier class.",
  "XYZ": "Groups items by monthly demand variability. X is the most consistent (CV ≤ 0.5), Y is more variable (0.5 < CV ≤ 1), and Z is the most variable (CV > 1).",
  "Demand Pattern": "Compares the latest month with the item’s peak month and checks its trend. At a 30% cutoff, 300 units or fewer against a 1,000-unit peak flags low demand unless the item is recovering. Check for stockouts or incomplete records before reducing orders.",
  "Demand CV": "Sample standard deviation of monthly quantity divided by its average, including zero-demand months. A larger value means less consistent demand. At least two months and a positive average are required.",
  "R": "Recency score. A more recent purchase receives a higher score.",
  "F": "Frequency score. More orders receive a higher score.",
  "M": "Value score. Uses revenue when available for all included accounts, otherwise quantity.",
  "Data Quality": "Checks the imported records for issues that affect the available analyses.",
  "Demand Analysis": "Review how each SKU contributes to demand and compare forecasts against historical sales.",
  "Stock Shortages": "Find the first date projected stock falls below zero for a product at a location.",
  "Customer Analysis": "Compare purchasing activity across accounts using recency, frequency and value.",
  "Replenishment": "Plan purchases and safety stock using demand, lead times and supplier constraints.",
  "Material Lots": "Check which batches of a material are available at a site on the planned use date.",
  "Batch Schedule": "Review planned production orders and the capacity slot assigned to each batch.",
  "Bill of Materials": "The components and quantities required to make a defined quantity of a product.",
  "Co-Packer Capacity": "Compare booked output to a contract manufacturer's capacity for a site and date.",
  "Material Planning": "Match each firm order's component needs with eligible lots and expected receipts.",
  "Recovery Scenarios": "Compare the current plan with a proposed change to a receipt or production date.",
  "BOM": "Bill of materials. Each row links a product revision to a direct component.",
  "MPS": "Master production schedule. Each row identifies a batch, its quantity, site and planned date.",
  "Revision": "A version of the product recipe with its own effective dates and component requirements.",
  "Yield": "Expected usable output as a percentage of the recipe's batch output.",
  "Scrap Allowance %": "Extra component quantity allowed for expected material losses.",
  "Gross Requirements": "Component quantities needed before subtracting eligible stock or receipts.",
  "Supply Allocation": "The lots and receipts assigned to cover a specific production order's requirements.",
  "Lot Availability": "Released, unreserved quantity usable on the selected date, subject to expiry checks.",
  "Projected Available Balance": "Estimated end-of-day stock after backlog, forecast demand and dated supply.",
  "Inbound receipts": "Units already on order that arrive at this location on the recorded due date.",
  "Production receipts": "Finished units from firm scheduled batches that arrive at this location that day, assuming the batches finish as planned.",
  "Peak Shortfall": "Largest projected shortage in the planning horizon, rounded up for whole units.",
  "Order By": "Latest order date based on the first shortage date and the selected supplier's lead time.",
  "Cycle Service Level (%)": "Target probability of completing a replenishment cycle without a stockout.",
  "Target Fill Rate (%)": "Target share of demand units served from stock across the selected items.",
  "Review Interval (Days)": "Time between replenishment reviews. Stock must cover demand until the next review and delivery.",
  "Forecast Accuracy": "Performance on the final historical periods that were held out of model selection.",
  "Time-Phased Requirements": "Component demand and available supply organized by the date each order needs material.",
};

export function TermHelp({ term, children }: { term: string; children?: string }) {
  const label = children ?? term;
  const help = Object.prototype.hasOwnProperty.call(definitions, term) ? definitions[term] : undefined;
  return help ? <Definition label={label} help={help}/> : <>{label}</>;
}

function Definition({label, help}: {label: string; help: string}) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [position, setPosition] = useState<{ left: number; top: number; above: boolean; width: number }>();
  const [pinned, setPinned] = useState(false);
  function close() { clearTimeout(timer.current); setPosition(undefined); setPinned(false); }
  function open() {
    clearTimeout(timer.current);
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(280, window.innerWidth - 24);
    const above = window.innerHeight - rect.bottom < 125 && rect.top > 125;
    setPosition({ width, left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      top: above ? rect.top - 5 : rect.bottom + 5, above });
  }
  function leave() {
    if (!pinned && document.activeElement !== anchor.current) timer.current = setTimeout(close, 180);
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  const visible = !!position;
  useEffect(() => {
    if (!visible) return;
    const outside = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node) && !bubble.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", close); document.removeEventListener("scroll", close, true);
    };
  }, [visible]);
  return <><button ref={anchor} className="term-help" type="button" aria-describedby={visible ? id : undefined}
    onPointerEnter={e => { if (e.pointerType !== "touch") open(); }} onPointerLeave={leave}
    onFocus={open} onBlur={close} onClick={() => { if (pinned) close(); else { open(); setPinned(true); } }}>
    {label}</button>
    {position && createPortal(<span ref={bubble} role="tooltip" id={id} className="term-definition"
      style={{ left: position.left, top: position.top, width: position.width, transform: position.above ? "translateY(-100%)" : undefined }}
      onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={leave}>{help}</span>, anchor.current?.closest("dialog[open]") ?? document.body)}
  </>;
}

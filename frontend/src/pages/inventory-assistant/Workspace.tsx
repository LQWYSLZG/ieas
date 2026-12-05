import { ToolSettings, clearToolSettings, useToolSetting } from "../../platform/workspace/tool-settings";
import { inventorySourceToken, useForecastReview, useRequirement } from "../../platform/workspace/requirements";
import { TrendChart } from "./TrendChart";
import { ExamplePicker } from "../../components/ImportHelp";
import { DataReset } from "../../components/DataReset";
import { aggregatePlanningFindings } from "../../platform/workspace/integrity";
import { useWorkspaceDatasets } from "../../platform/workspace/store";
import { workspace as suiteWorkspace } from "../../platform/workspace/store";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { WorkspaceSidebar } from "../../components/WorkspaceSidebar";
import {workspaceViews} from "./navigation";
import {warmUpBackend} from "../../lib/warmup";
import {DetailButton,  RecordFields, SheetDialog} from "./Worksheet";
import {Overview} from "./Overview";
import {emptyData as empty,useSharedData,setSharedData,setSharedScope,exitSharedPractice} from "./shared-data";
import {
  history,
  monthName,
  monthlyDemand,
  round,
  status,
} from "./analysis";
import { type Data, type Row, type ImportPolicy } from "./workbook";
import {Table} from "./Table";
import {customerReview} from "./customer-review";
import {AdvancedForecast,AdvancedClusters,AdvancedPlanning} from "./Advanced";
import {portfolioRank} from "./planning-input";
import { asset } from "../../lib/asset";
import "./workspace.css";
import "./workspace-modes.css";
import {ToolIcon} from "./ToolIcon";
import {LocationPicker} from "./LocationPicker";
import {ImportGuide} from "./ImportGuide";
import {ReadinessPanel} from "./ReadinessPanel";
import {readiness} from "./readiness";

type Entry = (typeof workspaceViews)[number];
function Select({
  label,
  value,
  options,
  set,
}: {
  label: string;
  value: string;
  options: string[];
  set: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
}
function Count({
  label,
  value,
  set,
  min,
  max,
}: {
  label: string;
  value: number;
  set: (v: number) => void;
  min: number;
  max: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n))
            set(Math.min(max, Math.max(min, Math.round(n))));
        }}
      />
    </label>
  );
}
const patternAdvice = {
  "Insufficient history": ["Fewer than 3 months", "Collect three months before judging the trend."],
  "Recovering": ["Recent rebound after decline", "Check whether the last three months reflect returning orders."],
  "No recent demand": ["No units in latest month", "Check stockouts and whether the month is complete."],
  "Declining": ["Low and trending down", "Review open orders before replenishing."],
  "Stagnant": ["At or below cutoff", "Check seasonality and the peak month for an unusual order."],
  "Active": ["Above low-demand cutoff", "Use monthly history to check for changes before reordering."],
} as const;

function Inventory({ data, forecast, modes }: { data: Data; forecast: boolean; modes: ReactNode }) {
  const [metric, setMetric] = useToolSetting("Workspace.metric", "Quantity");
  const [sku, setSku] = useToolSetting("Workspace.sku", "");
  const [limit, setLimit] = useToolSetting("Workspace.limit", 30);
  const [horizon, setHorizon] = useToolSetting("Workspace.horizon", 3);
  const [unitFilter, setUnitFilter] = useToolSetting("Workspace.unitFilter", "");
  const gates = useMemo(() => readiness(data).gates, [data]);
  const valued = gates.revenue && data.sales.some(r => r.value !== null);
  const basis = valued ? metric : "Quantity";
  const ranked = useMemo(() => portfolioRank(data.sales, basis === "Revenue"), [data, basis]);
  const items = useMemo(() => [...new Set(data.sales.map(row => row.item))].sort(), [data]);
  const selectedItem = items.includes(sku) ? sku : "";
  const forecastItem = selectedItem || items[0];
  const seriesItem = forecast ? forecastItem : selectedItem;
  const itemSales = useMemo(() => data.sales.filter(row => row.item === forecastItem), [data, forecastItem]);
  const units = useMemo(() => [...new Set(data.sales.flatMap(row => row.unit ? [row.unit] : []))].sort(), [data]);
  const unit = units.includes(unitFilter) ? unitFilter : units[0];
  const aggregateSales = useMemo(() => data.sales.filter(row => row.unit && row.unit === unit), [data, unit]);
  const lastMonth = useMemo(() => monthlyDemand(data.sales).slice(-1)[0]?.[0] ?? 0, [data]);
  const itemMonths = useMemo(() => monthlyDemand(itemSales), [itemSales]);
  const itemHistory = useMemo(() => history(itemMonths, lastMonth), [itemMonths, lastMonth]);
  const aggregateHistory = useMemo(() => history(monthlyDemand(aggregateSales), lastMonth), [aggregateSales, lastMonth]);
  const itemUnits = new Set(itemSales.map(row => row.unit));
  const itemUnit = itemUnits.size === 1 && itemSales[0]?.unit ? itemSales[0].unit : "Units (unconfirmed)";
  const sites = new Set(itemSales.map(row => row.location));
  const forecastSite = sites.size === 1 ? itemSales[0].location : "";
  const q = seriesItem ? itemHistory : aggregateHistory;
  const rows = useMemo(() => ranked.map(r => {
    const monthly = history(r.monthly, lastMonth);
    const [pattern, suggestion] = patternAdvice[status(monthly, limit)];
    const peak = monthly.length ? Math.max(...monthly) : 0;
    const latest = monthly[monthly.length - 1];
    const relativeDemand = peak > 0 && monthly.length >= 3
      ? pattern + " · " + (100 * latest / peak).toLocaleString(undefined, {maximumFractionDigits:1}) + "% of peak" : pattern;
    return { Item: r.item, [basis]: round(r.total, 2), "Cumulative %": r.pct, ABC: r.abc, XYZ: r.xyz,
      "Demand CV": r.cv === null ? null : round(r.cv, 3), "Demand Pattern": relativeDemand, "Suggested Review": suggestion };
  }), [ranked, basis, lastMonth, limit]);
  const skuSelector = <label>Selected SKU<select value={seriesItem} onChange={e=>setSku(e.target.value)}>
    {!forecast && <option value="">All Items</option>}
    {items.map(item=><option key={item} value={item}>{item}</option>)}
  </select></label>;
  if (forecast) return <>
    <div className="sc-demand-toolbar">{modes}</div>
      {gates.forecast ? <AdvancedForecast key={JSON.stringify([forecastItem,forecastSite,itemMonths,lastMonth])}
        skuSelector={skuSelector}
        horizonSelector={<Count label="Forecast horizon (months)" value={horizon} set={setHorizon} min={1} max={24}/>}
        unit={itemUnit} months={itemMonths} horizon={horizon} availableEnd={lastMonth} sku={forecastItem} site={forecastSite}/>
        : <p role="alert">Forecasting requires valid dates and consistent units. Review the findings in Data Management.</p>}
  </>;
  return <>
    <div className="sc-demand-toolbar">{modes}</div>
    {!forecast && <>
      <div className="sc-segment-cards">{["A","B","C"].map((category,i)=><div key={category} style={{ "--frame-accent": ["#80c7a1","#7eaade","#c5a2df"][i] } as CSSProperties}>
        <span>Class {category}</span><strong>{ranked.filter(r=>r.abc===category).length}</strong><small>SKUs · {basis.toLowerCase()} contribution</small></div>)}</div>
      {basis === "Revenue" && data.sales.some(row => row.value === null) && <p>Revenue ranking excludes rows without revenue or price.</p>}
      <Table title="ABC/XYZ Classification" rows={rows} choose={setSku} controls={
        <div className="sc-controls sc-classification-controls">
          <Select label="Rank items by" value={basis} options={valued ? ["Quantity","Revenue"] : ["Quantity"]} set={setMetric}/>
          <label>Low Demand Cutoff (% of Peak)
            <input type="number" min={10} max={90} defaultValue={limit}
              onChange={e => {if (e.target.validity.valid && Number.isFinite(e.target.valueAsNumber)) setLimit(e.target.valueAsNumber);}}
              onBlur={e => {e.target.value = String(limit);}}/>
          </label>
        </div>
      }/>
    </>}
    <section className="sc-panel">
      <h2>Demand History</h2>
      {!forecast && <div className="sc-controls">
        {skuSelector}
        {!seriesItem && units.length > 1 && <Select label="Unit of Measure" value={unit} options={units} set={setUnitFilter}/>}
      </div>}
      {!forecast && <>
        {!seriesItem && data.sales.some(row=>!row.unit) && <p>Rows without a unit are excluded from the total. Select an item to see its recorded quantities.</p>}
        {q.length > 0 ? <TrendChart key={JSON.stringify([seriesItem,unit])} title={seriesItem ? "Monthly Demand · "+seriesItem : "Monthly Demand · All Items"}
          unit={seriesItem ? itemUnit : unit} labels={q.map((_,i)=>monthName(lastMonth-q.length+i+1))}
          series={[{name:"Recorded demand",values:q,bars:true}]}/> : <p>No dated demand with a usable unit in this selection.</p>}
      </>}

    </section>
  </>;
}
function Accounts({ data }: { data: Data }) {
  const [sku,setSku]=useToolSetting("customers.sku","");
  const [view,setView]=useToolSetting("customers.worksheet","Account Segments");
  const [segment,setSegment]=useToolSetting("Workspace.segment","");
  const [account,setAccount]=useState<Row|null>(null);
  const items=useMemo(()=>Array.from(new Set(data.sales.map(s=>s.item))).sort(),[data]);
  const [measure,setMeasure]=useToolSetting("customers.measure","Units purchased");
  const {rows,basis,comparable,asOf,commonUnit,unit}=useMemo(()=>customerReview(data,sku),[data,sku]);
  const counts=new Map<string,number>();
  for(const row of rows){const name=String(row.Segment);counts.set(name,(counts.get(name)??0)+1);}
  const demandBasis=commonUnit && (measure!=="Revenue" || basis!=="Revenue")?"Units purchased":basis;
  const filtered=view==="Demand by Account"?[...rows].sort((a,b)=>Number(b[demandBasis])-Number(a[demandBasis])):
    view==="Order Cadence"?[...rows].sort((a,b)=>Number(b["Order cadence"]==="Past usual interval")-Number(a["Order cadence"]==="Past usual interval") || Number(b["Recency (days)"])-Number(a["Recency (days)"])):
    segment&&counts.has(segment)?rows.filter(r=>r.Segment===segment):rows;
  return <section className="iw-work"><div className="iw-panel">
    <div className="iw-toolbar">
      <label>Worksheet<select value={view} onChange={e=>setView(e.target.value)}>
        {["Account Segments","Demand by Account","Order Cadence"].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Product<select value={sku} onChange={e=>setSku(e.target.value)}><option value="">All Products</option>{items.map(i=><option key={i}>{i}</option>)}</select></label>
      {view==="Demand by Account" && commonUnit && basis==="Revenue" && <label>Rank by<select value={measure} onChange={e=>setMeasure(e.target.value)}><option>Units purchased</option><option>Revenue</option></select></label>}
      <DetailButton title="Explore Buying Patterns"><AdvancedClusters rows={rows} basisAllowed={comparable}/></DetailButton>
    </div>
    {Number.isFinite(asOf)&&<p className="iw-meta">As of {new Date(asOf*86400000).toISOString().slice(0,10)} · {rows.length} accounts</p>}
    {!rows.length?<p>No dated customer purchases in this scope.</p>: !comparable && view!=="Order Cadence"?<p role="status">Select a product with comparable units to compare accounts. Complete revenue in a single currency also supports comparison.</p>:<>
    {view==="Account Segments" && <><div className="iw-toolbar"><h2>Account Segments</h2>
      {segment && <button onClick={()=>setSegment("")}>Show All Accounts</button>}
      <DetailButton title="Segmentation Method"><p>Accounts are ranked by days since purchase, distinct orders and total {basis.toLowerCase()}. Missing invoice numbers use purchase dates. Scores compare accounts within the selected scope.</p></DetailButton></div>
      <div className="iw-segments">{Array.from(counts).map(([name,count],i)=><button key={name} aria-pressed={segment===name} onClick={()=>setSegment(segment===name?"":name)}>
        <span>{name}</span><i aria-hidden="true"><b style={{width:100*count/rows.length+"%",background:["#93d2b1","#d5b67b","#93b9e1","#bd9ad4","#c69e93"][i%5]}}/></i><small>{count} · {Math.round(100*count/rows.length)}%</small></button>)}</div></>}
    {view==="Demand by Account" && <p className="iw-meta">Share of total {demandBasis==="Units purchased"?"units purchased"+(unit?" ("+unit+")":""):demandBasis.toLowerCase()} for the selected products and location, including sales without an account ID in the total.</p>}
    {view==="Order Cadence" && <DetailButton title="Order Cadence Method"><p>At least four purchase dates are needed. Review an account when days since its last purchase exceed both 1.5 times its median interval and the upper quartile plus 1.5 interquartile ranges, rounded up. The comparison uses the latest sales date at the selected location.</p></DetailButton>}
    <Table compact title={view==="Account Segments"?"Customer Detail":view} rows={filtered}
      columns={view==="Order Cadence"?["Customer","Order cadence","Recency (days)","Median interval (days)","Review after (days)"]:view==="Demand by Account"?["Customer",demandBasis,demandBasis==="Units purchased"?"Unit share (%)":"Share (%)","Orders"]:["Customer","Segment","Recency (days)","Orders",basis]} review={setAccount}/>
    </>}
    {account && <SheetDialog title={String(account.Customer)} close={()=>setAccount(null)}><RecordFields row={comparable?account:Object.fromEntries(Object.entries(account).filter(([key])=>["Customer","Orders","Recency (days)","Purchase dates","Order cadence","Median interval (days)","Review after (days)"].includes(key)))}/></SheetDialog>}
  </div></section>;
}
const inventoryExamples = [
  { value: "matcha", label: "Matcha Soda Demand & Inventory", description: "Five matcha soda SKUs across three warehouses, with dated finished-goods balances." },
  { value: "manufacturing", label: "Manufacturing Demand & Inventory", description: "Practice with manufacturing demand and stock across two warehouses." },
  { value: "standard", label: "Sales History & Supplier Stock", description: "Practice with the original sales and supplier stock workbooks." },
  { value: "quality", label: "Data Quality Practice", description: "See how the import policy handles an exact repeat, a return, an invalid date, and a missing item." },
];
async function examples(kind: string) {
  const paths: Record<string, string[]> = {
    matcha: ["/examples/matcha/Matcha_Soda_Demand_History.csv", "/examples/matcha/Matcha_Soda_Stock_Balances.xlsx"],
    manufacturing: ["/supply-samples/manufacturing-demand.csv", "/supply-samples/manufacturing-stock.csv"],
    standard: ["/supply-samples/demand-history.xlsx", "/supply-samples/stock-suppliers.xlsx"],
  };
  return Promise.all(paths[kind].map(async path => {
    const response = await fetch(asset(path));
    if (!response.ok) throw Error("Example data is unavailable.");
    return new File([await response.blob()], path.slice(path.lastIndexOf("/") + 1));
  }));
}
function Screen({ entry, mode }: { entry: Entry; mode: string }) {
  const {data,scope:where}=useSharedData();
  const setWhere=setSharedScope;
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [menuOpen,setMenuOpen]=useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [example,setExample]=useToolSetting("Workspace.example", "manufacturing");
  const [policy, setPolicy] = useToolSetting<ImportPolicy>("Workspace.policy", "keep");
  const lotDataset = useWorkspaceDatasets().find(row => row.kind === "inventory-lots");
  const uploadedData = data.practice?.previous ?? data;
  const generation=useRef(0);
  const mounted = useRef(true);
  const parser = useRef<Worker|null>(null);
  const rejectParse=useRef<((e:Error)=>void)|null>(null);
  const parseTimer=useRef<ReturnType<typeof setTimeout>>();
  function cancelParse(){generation.current++;parser.current?.terminate();parser.current=null;clearTimeout(parseTimer.current);rejectParse.current?.(Error("File import cancelled."));rejectParse.current=null;setBusy(false);}
  useEffect(() => {
    mounted.current = true;
    warmUpBackend();
    return () => {
      mounted.current = false;generation.current++;
      parser.current?.terminate();clearTimeout(parseTimer.current);rejectParse.current?.(Error("Workspace closed."));
    };
  }, []);
  function apply(next: Data) {
    setSharedData(next);
    setWhere("All locations");
    setError("");

  }
  function resetWorkspace() {
    clearToolSettings("inventory");
    cancelParse();
    apply(empty);
    setHelpOpen(false);
    setMenuOpen(false);
    setPolicy("keep");
    setExample("manufacturing");

  }
  async function load(files: File[] | Promise<File[]>, mode: "upload" | "practice" | "remove" = "upload") {
    const job=++generation.current;
    const revision = suiteWorkspace.revision();
    setBusy(true);
    setHelpOpen(false);
    setError("");
    try {
      const selected = await files;
      const inputs = mode === "upload" ? [...(uploadedData.sourceFiles ?? []), ...selected] : selected;
      const importPolicy = mode === "remove" ? uploadedData.audit?.policy ?? policy : policy;
      if(!mounted.current||job!==generation.current)return;
      const parsed=await new Promise<Data>((resolve,reject)=>{
        const w=new Worker(new URL('./workbook.worker.ts',import.meta.url),{type:'module'});parser.current=w;rejectParse.current=reject;
        const finish=()=>{w.terminate();parser.current=null;rejectParse.current=null;clearTimeout(parseTimer.current);};
        w.onmessage=({data:r})=>{finish();if(r.error)reject(Error(r.error));else resolve(r.result);};
        w.onerror=()=>{finish();reject(Error("The import could not finish. Try uploading the files one at a time."));};
        parseTimer.current=setTimeout(()=>{finish();reject(Error('Import exceeded one minute. Try a smaller workbook.'));},60000);
        w.postMessage({files: inputs, policy: importPolicy, ...(mode === "remove" && {allowEmpty: true})});
      });
      if (!mounted.current||job!==generation.current||revision!==suiteWorkspace.revision()) return;
      if (mode === "practice") {
        apply({...parsed, practice: {
          previous: uploadedData,
          scope: data.practice?.scope ?? where,
        }});
      } else {
        apply({...parsed, sourceFiles: inputs});
        if ([...parsed.sales,...parsed.stock].some(row => row.location === where)) setWhere(where);
      }
    } catch (e) {
      if (mounted.current&&job===generation.current)
        setError(e instanceof Error ? e.message : "Unable to read workbook.");
    } finally {
      if (mounted.current&&job===generation.current) setBusy(false);
    }
  }
  function removeFile(index: number) {
    const remaining = (data.sourceFiles ?? []).filter((_, i) => i !== index);
    if (remaining.length) void load(remaining, "remove");
    else apply(empty);
  }
  function exitPractice() {
    if (!data.practice) return;
    exitSharedPractice();
    setError("");
  }

  const locations = useMemo(
    () =>
      [...new Set([...data.sales.map(r=>r.location), ...data.stock.map(r=>r.location)].filter(Boolean))].sort(),
    [data],
  );
  const filtered = useMemo(
    () =>
      where === "All locations"
        ? data
        : {
            ...data,
            sales: data.sales.filter((r) => r.location === where),
            stock: data.stock.filter((r) => r.location === where),
          },
    [data, where],
  );
  const [params,setParams] = useSearchParams();
  const forecastId=entry.id==="overview" ? params.get("forecast") : null;
  const reviewForecast=useForecastReview(forecastId);
  const forecast=reviewForecast && (where==="All locations" || reviewForecast.site===where) ? reviewForecast : undefined;
  const overviewData=useMemo(()=>forecast ? {...filtered,
    sales:filtered.sales.filter(r=>r.location===forecast.site && r.item===forecast.sku),
    stock:filtered.stock.filter(r=>r.location===forecast.site && r.item===forecast.sku),
  } : filtered,[filtered,forecast?.sku,forecast?.site]);
  const reviewId = entry.id === "replenishment" ? params.get("requirement") : null;
  const review = useRequirement(reviewId);
  const planningData = useMemo(() => review ? {...data,
    sales:data.sales.filter(r=>r.item===review.sku && r.location===review.site),
    stock:data.stock.filter(r=>r.item===review.sku && r.location===review.site)} : filtered, [review,data,filtered]);
  const gateData = entry.id === "replenishment" ? planningData : filtered;
  const crossFindings=useMemo(()=>lotDataset?.kind==="inventory-lots" ? aggregatePlanningFindings(lotDataset.data,gateData) : [],[lotDataset,gateData]);
  const gates = useMemo(() => readiness(gateData).gates, [gateData]);
  const accountData = useMemo(() => gates.revenue ? filtered : {
    ...filtered, sales: filtered.sales.map(row => ({...row, value: null})),
  }, [filtered, gates.revenue]);
  const [lastModes, setLastModes] = useToolSetting<Record<string, string>>("analysis-views", {}, data);
  useEffect(() => {
    if (entry.modes && data.sales.length && !reviewId)
      setLastModes(previous => previous[entry.id] === mode ? previous : {...previous, [entry.id]: mode});
  }, [entry, mode, data, reviewId, setLastModes]);
  const modeNavigation = data.sales.length > 0 && entry.modes && <nav className="sc-analysis-modes" aria-label={entry.name + " views"}>
        {entry.modes.map(option => <Link key={option.id} to={"/inventory-assistant/" + option.id + (reviewId ? "?requirement="+encodeURIComponent(reviewId) : "")}
          aria-current={option.id === mode ? "page" : undefined}>{option.name}</Link>)}
      </nav>;
  return (
    <div className="assistant-page assistant-inventory sc-workspace sc-app-shell">
      <WorkspaceSidebar
        title="Inventory Management"
        icon="/icons/inventory-assistant.png"
        label="Supply chain tools"
        menuOpen={menuOpen}
      >
        <button className="sc-mobile-menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          Tools menu
        </button>
        <nav>
          {workspaceViews.map((view, index) => (
            <div key={view.id}>
              {(index === 0 || workspaceViews[index - 1].group !== view.group) &&
                <div className="sc-nav-group">{view.group}</div>}
              <Link to={'/inventory-assistant/' + (view.id !== entry.id && lastModes[view.id] || view.id)}
                aria-current={entry.id === view.id ? "page" : undefined}
                className={entry.id === view.id ? 'sc-nav-active' : ''}
                onClick={() => setMenuOpen(false)}>
                <ToolIcon tool={view.id} />{view.name}
              </Link>
            </div>
          ))}
        </nav>
      </WorkspaceSidebar>
      <div className="sc-workspace-inner">
      <header className="sc-tool-header">
        <div>
          <h1><ToolIcon tool={entry.id} />{entry.name}</h1>
          <p>{entry.description}</p>
        </div>
        {entry.id !== "materials-lots" && !reviewId && locations.length > 0 && (
          <LocationPicker locations={locations} value={forecast?.site ?? where} onChange={location=>{setWhere(location);if(forecastId)setParams({}, {replace:true});}} />
        )}
      </header>
      <ToolSettings app="inventory" sources={[data]} scope={JSON.stringify([entry.id, where, reviewId])}>
      {entry.id !== "inventory-demand" && modeNavigation}
      {reviewId && <section className="sc-panel"><h2>{review ? review.sku+" · "+review.site : "Requirement Unavailable"}</h2>
        {review && <p>Shortage review: {review.quantity.toLocaleString()} {review.unit} before scheduled production · Needed {review.needDate} · {review.demandSource}.
          Replenishment sizes a separate order using its demand window, review interval and safety stock settings.</p>}
        <Link to="/inventory-assistant/replenishment">All Replenishment Items</Link></section>}
      {entry.id==="overview" && (forecastId && !forecast ?
        <section className="sc-panel"><p role="status">This forecast review is unavailable for the current dataset or location.</p><Link to="/inventory-assistant/overview">View All Items</Link></section>
        : (data.sales.length>0 || data.stock.length>0) && <Overview data={overviewData} forecast={forecast} />)}
      {entry.id==='data'&&<section className="sc-panel sc-import" aria-label="Import data">
        <div className="sc-file-area">
          <div className="sc-upload-actions">
          <label className="sc-upload">
            Upload Files
            <input
              type="file"
              aria-describedby="sc-upload-formats"
              accept=".xlsx,.xls,.csv"
              multiple
              disabled={busy}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (files.length) void load(files);
              }}
            />
          </label>
          <DataReset app="Inventory Management" icon="/icons/inventory-assistant.png" onReset={resetWorkspace}
            impact="This clears inventory uploads, examples and inventory planning results." />
          <button type="button" className="sc-help-toggle" aria-expanded={helpOpen}
            aria-controls="sc-upload-help" onClick={() => setHelpOpen(!helpOpen)}>
            HELP
          </button>
          </div>
          <small id="sc-upload-formats">Excel (.xlsx, .xls) or CSV · Select multiple files if needed</small>
        </div>
        <div id="sc-upload-help" className="sc-upload-help" hidden={!helpOpen}>
          <h2>File Requirements</h2>
          <ImportGuide />
          <div className="sc-help-settings">
            <section>
              <h3>Import Policy</h3>
              <div className="sc-help-select">
              <select aria-label="Import Policy" value={policy} disabled={busy}
                onChange={(event) => setPolicy(event.target.value as ImportPolicy)}>
                <option value="keep">Default</option>
                <option value="exclude">Remove Duplicates</option>
                <option value="strict">Strict</option>
              </select>
              </div>
              <p>{{
                keep: "Skips unusable rows and flags duplicates for review.",
                exclude: "Skips unusable rows and keeps one copy of each identical invoice line.",
                strict: "Stops on invalid entries or exact duplicates so you can fix them before importing.",
              }[policy]}</p>
            </section>
            <ExamplePicker options={inventoryExamples} value={example} onChange={setExample} disabled={busy}
              onLoad={()=>void load(example==='quality' ? Promise.resolve([new File(['Item,Quantity,Invoice Date,Invoice Number,Line ID,Warehouse,UOM,Currency,Revenue\nBolt,10,2026-01-01,I1,1,Main,EA,USD,20\nBolt,10,2026-01-01,I1,1,Main,EA,USD,20\nBolt,-2,2026-01-02,I2,1,Main,EA,USD,-4\nNut,5,bad-date,I3,1,Main,EA,USD,5\n,4,2026-01-03,I4,1,Main,EA,USD,4'],'synthetic-quality-check.csv')]) : examples(example), "practice")} />
          </div>
        </div>
        {busy && <p role="status">Reading workbook… <button onClick={cancelParse}>Cancel import</button></p>}
        {error && <p role="alert">{error}</p>}
        {data.practice && (
          <ul className="sc-imported-files" aria-label="Example dataset">
            <li className="sc-loaded-file">
              <strong>Example Dataset</strong>
              <button type="button" disabled={busy} aria-label="Remove example dataset" onClick={exitPractice}>Remove</button>
            </li>
          </ul>
        )}
        {!!data.sourceFiles?.length && (
          <ul className="sc-imported-files" aria-label="Uploaded files">
            {data.sourceFiles.map((file, index) => (
              <li key={index} className="sc-loaded-file">
                <strong>{file.name}</strong>
                <button type="button" disabled={busy} aria-label={`Remove ${file.name}`} onClick={() => removeFile(index)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

      </section>}
      {entry.id === "data" && (data.sales.length > 0 || data.stock.length > 0 || data.audit) && (
        <ReadinessPanel data={filtered} scope={where} shared={crossFindings} />
      )}
      {!!data.sales.length && (!reviewId || review) && (
        <>
          {!['data','quality','overview','materials-lots'].includes(entry.id)&& <>
          {entry.id === "replenishment" && crossFindings.some(f=>!review || (f.Item===review.sku && f.Location===review.site)) ? <><p role="alert">Resolve overlapping lot and stock data before aggregate replenishment.</p><Table compact title="Shared Data Checks" rows={crossFindings} /></> : !gateData.sales.length ? <p role="status">No demand history at this location.</p> : !gates.quantity ? <p role="alert">Quantity analyses blocked. Resolve conflicting units in the quality findings and re-import.</p> : entry.id === "replenishment" && !gates.planning ? <p role="alert">Planning blocked. Resolve dates, units or purchase currencies in the quality findings.</p> : entry.id === "inventory-demand" ? (
            <Inventory key={JSON.stringify([inventorySourceToken(data),where])} modes={modeNavigation} data={filtered} forecast={mode==='forecast'} />
          ) : entry.id === "replenishment" ? (
            <AdvancedPlanning key={reviewId || "all"} data={planningData} />
          ) : (
            <Accounts key={JSON.stringify([inventorySourceToken(data),where])} data={accountData} />
          )}</>}
        </>
      )}
      {entry.id !== "materials-lots" && entry.id !== "data" && !data.sales.length && (entry.id !== "overview" || !data.stock.length) && (
        <section className="sc-panel sc-empty-tool">
          <h2>Add Data To Get Started</h2>
          <Link className="sc-empty-tool-action" to="/inventory-assistant/data">
            <ToolIcon tool="data" />
            Data Management
          </Link>
        </section>
      )}
      </ToolSettings>
    </div></div>
  );
}
export default function Workspace() {
  const { workspace } = useParams();
  const [params]=useSearchParams();
  if(workspace==="portfolio" || workspace==="customer-patterns")return <Navigate replace to={{pathname:"/inventory-assistant/"+(workspace==="portfolio"?"replenishment":"customers"),search:params.toString()}}/>;
  if(workspace==="quality")return <Navigate replace to="/inventory-assistant/data"/>;
  const mode = workspace ?? "data";
  const entry = workspaceViews.find(view => view.id === mode || view.modes?.some(option => option.id === mode));
  return entry ? (
    <ToolSettings app="inventory"><Screen entry={entry} mode={mode} /></ToolSettings>
  ) : (
    <Navigate replace to="/inventory-assistant" />
  );
}

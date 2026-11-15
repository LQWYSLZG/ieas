import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Navigate, useParams } from "react-router-dom";
import {CircuitBack} from "../../components/AssistantHeader";
import {workspaceViews} from "./navigation";
import {warmUpBackend} from "../../lib/warmup";
import {Overview} from "./Overview";
import {emptyData as empty,useSharedData,setSharedData,setSharedScope} from "./shared-data";
import {
  history,
  monthName,
  round,
  status,
} from "./analysis";
import { type Data, type ImportPolicy } from "./workbook";
import {Table} from "./Table";
import {AdvancedForecast,AdvancedClusters,AdvancedPlanning} from "./Advanced";
import {portfolioRank, reliableCustomers} from "./planning-input";
import { asset } from "../../lib/asset";
import "./workspace.css";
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
function Inventory({ data,forecast=false }: { data: Data;forecast?:boolean }) {
  const [metric, setMetric] = useState("Quantity"),
    [sku, setSku] = useState(""),
    [limit, setLimit] = useState(30),
    [horizon, setHorizon] = useState(3);
  const valued = readiness(data).gates.revenue && data.sales.some((r) => r.value !== null),
    basis = valued ? metric : "Quantity";
  const ranked = useMemo(
    () => portfolioRank(data.sales, basis === "Revenue"),
    [data, basis],
  );
  const lastMonth = ranked.reduce(
    (v, r) => Math.max(v, r.monthly[r.monthly.length - 1]?.[0] ?? 0),
    0,
  );
  const selected = ranked.find((r) => r.item === sku) ?? ranked[0];
  const q = history(selected?.monthly ?? [], lastMonth);
  const rows = useMemo(
    () =>
      ranked.map((r) => ({
        Item: r.item,
        [basis]: round(r.total, 2),
        "Cumulative %": r.pct,
        ABC: r.abc,
        XYZ: r.xyz,
        "Demand CV": r.cv === null ? null : round(r.cv, 3),
        "Demand health": status(history(r.monthly, lastMonth), limit),
      })),
    [ranked, basis, lastMonth, limit],
  );
  const pick = (s: string) => {
    setSku(s);

  };
  return (
    <>
      {!forecast && <><div className="sc-segment-cards">{['A','B','C'].map((category,i)=><div key={category} style={{ "--frame-accent": ['#80c7a1','#7eaade','#c5a2df'][i] } as CSSProperties}><span>Class {category}</span><strong>{ranked.filter(r=>r.abc===category).length}</strong><small>SKUs · {basis.toLowerCase()} contribution</small></div>)}</div><div className="sc-controls">
        <Select
          label="Rank items by"
          value={basis}
          options={valued ? ["Quantity", "Revenue"] : ["Quantity"]}
          set={setMetric}
        />
        <Count
          label="Low demand threshold (% of peak)"
          value={limit}
          set={setLimit}
          min={10}
          max={90}
        />
      </div>
      {basis === "Revenue" && data.sales.some((s) => s.value === null) && (
        <p>Rows without revenue or price are excluded from value ranking.</p>
      )}
      <details className="sc-method"><summary>Classification Method</summary><p>ABC uses cumulative contribution: the item crossing 80% stays in A, and the item crossing 95% stays in B. XYZ uses the sample coefficient of variation across calendar months, including zero-demand months (X ≤ 0.5, Y ≤ 1, Z &gt; 1). Health labels describe demand patterns, not physical stock or proven obsolescence.</p></details>
      <Table title="SKU Priorities" rows={rows} choose={pick} /></>}
      {selected && (
        <section className="sc-panel">
          <h2>{forecast ? "Select Demand Series" : "Item Detail"}</h2>
          <div className="sc-controls">
            <Select
              label="Selected SKU"
              value={selected.item}
              options={ranked.map((r) => r.item)}
              set={pick}
            />
            {forecast && <Count
              label="Forecast horizon (months)"
              value={horizon}
              set={setHorizon}
              min={1}
              max={24}
            />}
          </div>
          {q.length > 0 && (
            <figure>
              <figcaption>Monthly Demand · Units</figcaption>
              <div className="sc-chart">
                {q.map((v, i) => (
                  <i
                    key={i}
                    style={{ height: (100 * v) / Math.max(1, ...q) + "%" }}
                    title={monthName(lastMonth - q.length + i + 1) + ": " + v}
                  />
                ))}
              </div>
              <figcaption>
                {monthName(lastMonth - q.length + 1)} — {monthName(lastMonth)}
              </figcaption>
            </figure>
          )}
          {forecast && (readiness(data).gates.forecast ? <AdvancedForecast values={q} horizon={horizon} lastMonth={lastMonth} sku={selected.item}/> : <p role="alert">Forecast blocked: correct invalid dates or conflicting units in the quality findings.</p>)}
        </section>
      )}
    </>
  );
}
function Accounts({ data,patterns=false }: { data: Data;patterns?:boolean }) {
  const rows = useMemo(() => reliableCustomers(data.sales), [data]);
  if (!rows.length)
    return <p>Customer Name and Invoice Date are required for segmentation.</p>;
  if(patterns)return <AdvancedClusters rows={rows}/>;
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r.Segment);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return (
    <>
      <div className="sc-segment-cards">
        {[...counts].map(([s, n],i) => (
          <div key={s} style={{ "--frame-accent": ["#80c7a1","#7eaade","#c5a2df","#e1b772"][i%4] } as CSSProperties}><span>{s}</span><strong>{n}</strong><small>{(n/rows.length*100).toFixed(1)}% of included accounts</small></div>
        ))}
      </div>
      <details className="sc-method"><summary>Segmentation Method & Interpretation</summary><p>
        Recency is measured at the latest invoice date. Frequency uses distinct
        invoices, or distinct purchase dates when invoice numbers are
        unavailable.
      </p>
      <p>Equal values receive equal RFM scores. Monetary analysis uses revenue only when every included row has it; otherwise all customers are compared by quantity. These are descriptive segments, not churn probabilities.</p></details>
      <Table title="Customer Detail" rows={rows} />

    </>
  );
}
async function examples(stock: boolean, manufacturing = false) {
  return Promise.all(
    (manufacturing ? (stock ? ["manufacturing-demand", "manufacturing-stock"] : ["manufacturing-demand"]) : stock ? ["demand-history", "stock-suppliers"] : ["demand-history"]).map(
      async (n) => {
        const r = await fetch(asset("/supply-samples/" + n + (manufacturing ? ".csv" : ".xlsx")));
        if (!r.ok) throw Error("Example data is unavailable.");
        return new File([await r.blob()], n + (manufacturing ? ".csv" : ".xlsx"));
      },
    ),
  );
}
function Screen({ entry }: { entry: Entry }) {
  const {data,scope:where}=useSharedData();
  const setWhere=setSharedScope;
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [menuOpen,setMenuOpen]=useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [example,setExample]=useState("manufacturing");
  const [policy, setPolicy] = useState<ImportPolicy>("keep");
  const [resetNotice, setResetNotice] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>();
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
      clearTimeout(resetTimer.current);
      parser.current?.terminate();clearTimeout(parseTimer.current);rejectParse.current?.(Error("Workspace closed."));
    };
  }, []);
  function apply(next: Data) {
    setSharedData(next);
    setWhere("All locations");
    setError("");

  }
  function resetWorkspace() {
    cancelParse();
    apply(empty);
    setHelpOpen(false);
    setMenuOpen(false);
    setPolicy("keep");
    setExample("manufacturing");
    setResetNotice(true);
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setResetNotice(false), 3200);
  }
  async function load(files: File[] | Promise<File[]>, mode: "upload" | "practice" | "remove" = "upload") {
    const job=++generation.current;
    setBusy(true);
    setHelpOpen(false);
    setResetNotice(false);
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
      if (!mounted.current||job!==generation.current) return;
      if (mode === "practice") {
        apply({...parsed, practice: {
          previous: uploadedData,
          scope: data.practice?.scope ?? where,
        }});
      } else {
        apply({...parsed, sourceFiles: inputs});
        if (parsed.sales.some((row) => row.location === where)) setWhere(where);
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
    apply(data.practice.previous);
    setWhere(data.practice.scope);
  }

  const locations = useMemo(
    () =>
      [...new Set(data.sales.map((r) => r.location).filter(Boolean))].sort(),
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
  return (
    <div className="assistant-page assistant-inventory sc-workspace sc-app-shell">
      <aside className={'sc-app-nav '+(menuOpen?'sc-app-nav-open':'')} aria-label="Supply chain tools"><CircuitBack/><div className="sc-sidebar-identity"><img src={asset("/icons/inventory-assistant.png")} alt=""/><span>Inventory Management</span></div><button className="sc-mobile-menu" aria-expanded={menuOpen} onClick={()=>setMenuOpen(!menuOpen)}>Tools menu</button><nav>{workspaceViews.map((view,i)=><div key={view.id}>{(i===0||workspaceViews[i-1].group!==view.group)&&<div className="sc-nav-group">{view.group}</div>}<NavLink to={'/inventory-assistant/'+view.id} className={entry.id===view.id?'sc-nav-active':''} onClick={()=>setMenuOpen(false)}><ToolIcon tool={view.id} />{view.name}</NavLink></div>)}</nav></aside>
      <div className="sc-workspace-inner">
      <header className="sc-tool-header">
        <div>
          <h1><ToolIcon tool={entry.id} />{entry.name}</h1>
          <p>{entry.description}</p>
        </div>
        {locations.length > 0 && (
          <LocationPicker locations={locations} value={where} onChange={setWhere} />
        )}
      </header>
      {entry.id === "overview" && (data.sales.length > 0 || data.stock.length > 0) && <Overview data={filtered} />}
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
          <span className="sc-reset-control" data-tooltip="Reset App And Clear Data">
            <button type="button" className="sc-help-toggle sc-reset-button"
              aria-label="Reset Inventory Management" onClick={resetWorkspace}>
              <span aria-hidden="true">♻</span>
            </button>
          </span>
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
            <section>
              <h3>Example Datasets</h3>
              <div className="sc-help-example-controls">
                <div className="sc-help-select">
                <select aria-label="Example dataset" value={example} disabled={busy} onChange={(event) => setExample(event.target.value)}>
                  <option value="manufacturing">Manufacturing Demand &amp; Inventory</option>
                  <option value="standard">Sales History &amp; Supplier Stock</option>
                  <option value="quality">Data Quality Practice</option>
                </select>
                </div>
                <button disabled={busy} onClick={()=>void load(example==='quality' ? Promise.resolve([new File(['Item,Quantity,Invoice Date,Invoice Number,Line ID,Warehouse,UOM,Currency,Revenue\nBolt,10,2026-01-01,I1,1,Main,EA,USD,20\nBolt,10,2026-01-01,I1,1,Main,EA,USD,20\nBolt,-2,2026-01-02,I2,1,Main,EA,USD,-4\nNut,5,bad-date,I3,1,Main,EA,USD,5\n,4,2026-01-03,I4,1,Main,EA,USD,4'],'synthetic-quality-check.csv')]) : examples(true,example==='manufacturing'), "practice")}>Load selected example</button>
              </div>
              <p>{{
                manufacturing: "Practice with manufacturing demand and stock across two warehouses.",
                standard: "Practice with the original sales and supplier stock workbooks.",
                quality: "See how the import policy handles an exact repeat, a return, an invalid date, and a missing item.",
              }[example]}</p>
            </section>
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
        {resetNotice && (
          <div className="sc-reset-toast" role="status">
            <img src={asset("/icons/inventory-assistant.png")} alt="" />
            <strong>Inventory Management has been reset successfully!</strong>
          </div>
        )}
      </section>}
      {entry.id === "data" && (data.sales.length > 0 || data.stock.length > 0 || data.audit) && (
        <ReadinessPanel data={filtered} scope={where} />
      )}
      {!!data.sales.length && (
        <>
          {!['data','quality','overview'].includes(entry.id)&& <>
          {!readiness(filtered).gates.quantity ? <p role="alert">Quantity analyses blocked. Resolve conflicting units in the quality findings and re-import.</p> : ["replenishment","portfolio"].includes(entry.id) && !readiness(filtered).gates.planning ? <p role="alert">Planning blocked. Resolve dates, units or purchase currencies in the quality findings.</p> : ["inventory-demand","forecast"].includes(entry.id) ? (
            <Inventory data={filtered} forecast={entry.id==='forecast'} />
          ) : ["replenishment","portfolio"].includes(entry.id) ? (
            <AdvancedPlanning data={filtered} mode={entry.id==='portfolio'?'portfolio':'plan'} />
          ) : (
            <Accounts patterns={entry.id==='customer-patterns'} data={readiness(filtered).gates.revenue?filtered:{...filtered,sales:filtered.sales.map(r=>({...r,value:null}))}} />
          )}</>}
        </>
      )}
      {entry.id !== "data" && !data.sales.length && (entry.id !== "overview" || !data.stock.length) && (
        <section className="sc-panel sc-empty-tool">
          <h2>Add Data To Get Started</h2>
          <Link className="sc-empty-tool-action" to="/inventory-assistant/data">
            <ToolIcon tool="data" />
            Data Management
          </Link>
        </section>
      )}
    </div></div>
  );
}
export default function Workspace() {
  const { workspace } = useParams();
  if(workspace==="quality")return <Navigate replace to="/inventory-assistant/data"/>;
  const entry = workspaceViews.find((c) => c.id === (workspace ?? "data"));
  return entry ? (
    <Screen entry={entry} />
  ) : (
    <Navigate replace to="/inventory-assistant" />
  );
}

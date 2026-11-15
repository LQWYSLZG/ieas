import {useMemo,useState} from 'react';
import type {Data} from './workbook';
import {analysisReadiness, readiness} from './readiness';
import {Table} from './Table';
export function ReadinessPanel({data,scope}:{data:Data;scope:string}){
 const [date,setDate]=useState(new Date().toISOString().slice(0,10));
 const day=Date.parse(date)/86400000;
 const result=useMemo(()=>readiness(data,day),[data,day]);
 const audits=[data.audit,data.stockAudit].filter((a):a is NonNullable<Data['audit']>=>!!a);
 const issues = result.issues;
 const capabilities = analysisReadiness(data, result);
 const excluded = data.audit?.excluded ?? data.skipped;
 const exceptionCounts = audits.flatMap((audit) =>
   Object.entries(audit.counts).map(([Reason, Count]) => ({Reason, Count})));
 const sourceFindings = exceptionCounts.reduce((total, row) => total + row.Count, 0);
 const [evidenceOpen, setEvidenceOpen] = useState(false);
 function download(){const report={version:'1.0',scope,reviewDate:date,readiness:result,analysisReadiness:capabilities,imports:audits,limitations:['Readiness is not certification of source accuracy.','Review date checks freshness; history is not filtered.','Import counts cover whole files; diagnostics use the selected warehouse scope.','Source filenames and SKU diagnostics are included; raw transactions are not.']};const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='FORGEYI-data-quality.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="sc-panel sc-quality" aria-label="Data readiness and quality">
 <div className="sc-section-heading"><h2>Data Readiness & Trust</h2><button type="button" onClick={download}>Export Quality Report</button></div>
 <div className="sc-quality-summary">
   <div><span>Demand Rows In Scope</span><strong>{data.sales.length.toLocaleString()}</strong></div>
   <div><span>Stock Records In Scope</span><strong>{data.stock.length.toLocaleString()}</strong></div>
   <div><span>Checks To Review</span><strong>{issues.length.toLocaleString()}</strong></div>
   <div><span>Demand Rows Skipped</span><strong>{excluded.toLocaleString()}</strong></div>
 </div>
 <p className="sc-muted">Scope: {scope === "All locations" ? "All Locations" : scope}. Skipped rows and file findings cover the entire import.</p>
 {sourceFindings > 0 && (
   <div className="sc-source-findings">
     <span>{sourceFindings.toLocaleString()} import events across all files. A row can have more than one event.</span>
     <button type="button" onClick={() => {
       setEvidenceOpen(true);
       document.getElementById("sc-import-evidence")?.scrollIntoView?.({block: "nearest"});
     }}>View Import Evidence</button>
   </div>
 )}
 {!data.sales.length && <p>Add demand history to check which analyses are available.</p>}
 <div className="sc-findings-heading"><h3>Quality Findings & Next Steps</h3></div>
 <div className="sc-finding-grid">
 {issues.map((issue,i)=>{const blocked=String(issue.Impact).toLowerCase().includes('blocked');return <article key={i} className={'sc-finding-card '+(blocked?'sc-finding-blocked':'sc-finding-review')}><div className="sc-finding-top"><span className="sc-finding-badge">{blocked?'ANALYSIS BLOCKED':'REVIEW NEEDED'}</span><span className="sc-finding-count">Count: {Number(issue.Count).toLocaleString()}</span></div><h3>{String(issue.Check).replace(/\b[a-z](?<!'\w)/g, (letter) => letter.toUpperCase())}</h3><p>{issue.Impact}</p><div className="sc-finding-action"><span>NEXT STEP</span><p>{issue['Next step']}</p></div></article>;})}
 {!issues.length&&!!data.sales.length&&<article className="sc-finding-card sc-finding-clear"><h3>No Issues Detected In The Accepted Records</h3><p>The implemented checks found no issues. Confirm source completeness before using results; this is not certification of accuracy.</p></article>}
 </div>

 {issues.length>0&&<details className="sc-quality-details"><summary>Findings & Excel Export</summary><Table compact title="Quality Findings" rows={issues}/></details>}
 <details className="sc-quality-details"><summary>Analysis Readiness</summary><Table compact title="Analysis Readiness" rows={capabilities}/></details>
 <details className="sc-quality-details"><summary>Review Settings</summary>
 <div className="sc-controls"><label>Review date<input type="date" value={date} onChange={e=>{if(e.target.value&&Number.isFinite(Date.parse(e.target.value)))setDate(e.target.value);}}/></label>{result.latest!==null&&<button onClick={()=>setDate(new Date(result.latest!*86400000).toISOString().slice(0,10))}>Use latest data date</button>}</div>
 <p className="sc-muted">Freshness threshold: 90 days. Review date does not filter history. Unobserved periods may mean zero sales, missing files or stockouts; confirm completeness before forecasting.</p>
 {data.audit&&<p>Whole-file demand import: {data.audit.candidates} rows read = {data.audit.accepted} accepted + {data.audit.excluded} excluded. Blank rows are ignored. Import policy: {{keep:'Default',exclude:'Remove Duplicates',strict:'Strict'}[data.audit.policy]}. Change the import policy and re-import to apply a different policy.</p>}
 </details>
 {result.coverage.length > 0 && <details className="sc-quality-details"><summary>SKU / Warehouse Stock Matching</summary><Table compact title="Stock Coverage" rows={result.coverage}/></details>}
 <details id="sc-import-evidence" className="sc-quality-details" open={evidenceOpen} onToggle={(event) => setEvidenceOpen(event.currentTarget.open)}><summary>Import Evidence</summary>
 <p>Up to 200 source references per import. Reason counts cover all recorded events.</p>
 <Table compact title="Source Files" rows={audits.flatMap((a,i)=>a.sources.map(s=>({Import:i===0?'Original':'Replacement stock',File:s.name,'SHA-256':s.sha256??'Unavailable'})))}/>
 <Table compact title="Column Mappings" rows={audits.flatMap(a=>a.mappings.map(m=>({...m})))}/>
 <Table compact title="Exception Counts" rows={exceptionCounts}/>
 <Table compact title="Original Row References" rows={audits.flatMap(a=>a.issues.map(i=>({...i})))}/></details>
 </section>;
}

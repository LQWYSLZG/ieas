import { useToolSetting } from "../../platform/workspace/tool-settings";
import {DetailButton, Measures} from "./Worksheet";
import {useMemo,useState} from 'react';
import type {Data, Row} from './workbook';
import {analysisReadiness, readiness} from './readiness';
import {Table} from './Table';
export function ReadinessPanel({data,scope,shared=[]}:{data:Data;scope:string;shared?:Row[]}){
 const [date,setDate]=useToolSetting("ReadinessPanel.date", new Date().toISOString().slice(0,10));
 const day=Date.parse(date)/86400000;
 const result=useMemo(()=>readiness(data,day),[data,day]);
 const audits=[data.audit,data.stockAudit].filter((a):a is NonNullable<Data['audit']>=>!!a);
 const issues = result.issues;
 const capabilities = analysisReadiness(data, result);
 const excluded = data.audit?.excluded ?? data.skipped;
 const exceptionCounts = audits.flatMap((audit) =>
   Object.entries(audit.counts).map(([Reason, Count]) => ({Reason, Count})));
 const sourceFindings = exceptionCounts.reduce((total, row) => total + row.Count, 0);
 const [worksheet,setWorksheet]=useToolSetting("quality-worksheet","Quality Findings");
 const [evidence,setEvidence]=useState("Exception Counts");
 const evidenceTables:Record<string,Row[]>={
   "Exception Counts":exceptionCounts,
   "Source Files":audits.flatMap((a,i)=>a.sources.map(s=>({Import:i===0?"Original":"Replacement stock",File:s.name,"SHA-256":s.sha256??"Unavailable"}))),
   "Column Mappings":audits.flatMap(a=>a.mappings.map(m=>({...m}))),
   "Original Row References":audits.flatMap(a=>a.issues.map(i=>({File:i.file,Worksheet:i.sheet,Row:i.row,Column:i.field??"—",Value:i.value??"—",Finding:i.reason}))),
 };
 const sheets:Record<string,Row[]>={"Quality Findings":issues,"Analysis Readiness":capabilities,"Stock Coverage":result.coverage};
 if(shared.length) sheets["Shared Data Checks"]=shared;
 const active=worksheet in sheets?worksheet:"Quality Findings";
 function download(){const report={version:'1.0',scope,reviewDate:date,readiness:result,analysisReadiness:capabilities,sharedDataChecks:shared,imports:audits.map(a=>({...a,issues:a.issues.map(({value:_value,...issue})=>issue)})),limitations:['Readiness is not certification of source accuracy.','Review date checks freshness; history is not filtered.','Import counts cover whole files; diagnostics use the selected warehouse scope.','Source filenames and SKU diagnostics are included; raw transactions are not.']};const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='FORGEYI-data-quality.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="iw-work iw-quality" aria-label="Data readiness and quality">
  <section className="iw-panel"><div className="iw-toolbar"><h2>Data Quality</h2><button type="button" className="iw-secondary" onClick={download}>Export Quality Report</button></div>
  <div className="iw-toolbar"><label>Worksheet<select value={active} onChange={e=>setWorksheet(e.target.value)}>{Object.keys(sheets).map(name=><option key={name}>{name}</option>)}</select></label>
  <label>Review date<input type="date" value={date} onChange={e=>{if(e.target.value&&Number.isFinite(Date.parse(e.target.value)))setDate(e.target.value);}}/></label>
  <DetailButton title="Review Settings">
    <p>{scope} · {data.sales.length.toLocaleString()} demand rows · {data.stock.length.toLocaleString()} stock records</p>
    <Measures values={{"SKUs With Demand":new Set(data.sales.map(r=>r.item)).size,"Customer Accounts":new Set(data.sales.map(r=>r.customer).filter(Boolean)).size}}/>
    <p>The review date checks freshness against a 90-day threshold. All uploaded history is included.</p>
    {result.latest!==null&&<button onClick={()=>setDate(new Date(result.latest!*86400000).toISOString().slice(0,10))}>Use latest data date</button>}
  </DetailButton>
  <DetailButton title="Import Details" label="View Import Details"><Measures values={{"Import Events":sourceFindings,"Demand Rows Skipped":excluded}}/>
    <p>Counts cover all imported files. One row can have several findings. Up to 200 source references are available per import.</p>
    {data.audit&&<p>{data.audit.candidates} demand rows read · {data.audit.accepted} accepted · {data.audit.excluded} excluded · Policy: {{keep:"Default",exclude:"Remove Duplicates",strict:"Strict"}[data.audit.policy]}</p>}
    <label>Import evidence<select value={evidence} onChange={e=>setEvidence(e.target.value)}>{Object.keys(evidenceTables).map(k=><option key={k}>{k}</option>)}</select></label>
    {evidenceTables[evidence].length?<Table compact title={evidence} rows={evidenceTables[evidence]}/>:<p>No {evidence.toLowerCase()} recorded.</p>}
  </DetailButton></div>
  <p className="iw-meta">{scope} · {sourceFindings.toLocaleString()} whole-file import events</p>
  {sheets[active].length?<Table compact title={active} rows={sheets[active]}/>:<p role="status">{active==="Quality Findings"?"No quality findings in the accepted records.":"No stock matches to display."}</p>}

  </section>
 </section>;
}

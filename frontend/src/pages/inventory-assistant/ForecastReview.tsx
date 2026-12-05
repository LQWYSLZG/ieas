import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { setForecastIntent } from "../../platform/workspace/requirements";
import { monthName } from "./analysis";
import { ForecastChart, displayMonth } from "./ForecastChart";
import { Table } from "./Table";
import { workbookBytes, type Row } from "./workbook";
import "./forecast-review.css";

export type ForecastResult = {
  model:string; validation:Row[]; test:Row[]; forecast:Row[];
  testRows:Row[]; notes:string[]; weak:boolean; routing?:string[];
};

const format = (v:number)=>v.toLocaleString(undefined,{maximumFractionDigits:2});
const names:Record<string,string>={Naive:"Last observed month",SES:"Exponential smoothing","Croston SBA":"Croston (SBA)",TSB:"Teunter–Syntetos–Babai",ADIDA:"Aggregate–disaggregate (ADIDA)"};

function Measure({label,value,unit,detail}:{label:string;value:number;unit:string;detail:string}) {
  return <div><dt>{label}</dt><dd>{format(value)} <small>{unit}</small></dd><span>{detail}</span></div>;
}

export function ForecastReview({result,values,sku,site,unit,lastMonth,horizon}:{
  result:ForecastResult|null;values:number[];sku:string;site:string;unit:string;lastMonth:number;horizon:number;
}) {
  const navigate=useNavigate();
  const evidence=useRef<HTMLDialogElement>(null);
  const drag = useRef<{x:number; left:number} | null>(null);
  if (!values.length) return <div className="fc-invalid" role="status">Choose a valid history period to view monthly demand.</div>;
  const future=result?.forecast.map(r=>Number(r["Forecast units"])) ?? [];
  const latest=values[values.length-1];
  const nextMonth=monthName(lastMonth+1);
  const total=(list:number[])=>list.reduce((a,b)=>a+b,0);
  const months=result?.testRows.length ?? 0;
  const testPeriod=months===1 ? displayMonth(lastMonth) : months ? displayMonth(lastMonth-months+1)+" – "+displayMonth(lastMonth) : "";
  const mae=Number(result?.test[0].MAE);
  const benchmark=result?.test[1]?.MAE;
  const model=result ? names[result.model] ?? result.model : "";
  const shown=result ? future : values.slice(-Math.min(6,values.length));
  const firstShown=result ? lastMonth+1 : lastMonth-shown.length+1;
  function downloadForecast() {
    const rows=future.map((v,i)=>({SKU:sku,Location:site||"All locations",Month:monthName(lastMonth+i+1),Unit:unit,Forecast:v}));
    const url=URL.createObjectURL(new Blob([workbookBytes(rows)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
    const link=document.createElement("a");
    link.href=url; link.download=sku+"-monthly-forecast.xlsx"; link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <>
    <div className="fc-analysis">
      <dl className="fc-measures" aria-label={result?"Forecast summary":"Recorded demand summary"}>
        <Measure label={result?"Next Month’s Demand":"Latest Actual Demand"} value={result?future[0]:latest} unit={unit} detail={displayMonth(lastMonth+(result?1:0))}/>
        <Measure label={result?"Total Forecast Demand":"Total Recorded Demand"} value={total(result?future:values)} unit={unit} detail={result?horizon+"-month forecast":values.length+" months of history"}/>
        <Measure label={result?"Average Forecast Error":"Monthly Average"} value={result?mae:total(values)/values.length} unit={unit} detail={result?"Tested on "+months+" "+(months===1?"month":"months"):"Selected history"}/>
      </dl>
      <div className="fc-chart-card">
        <ForecastChart actual={values} future={future} horizon={horizon} lastMonth={lastMonth} unit={unit}/>
        <div className="fc-sheet-title"><h3>{result?"Monthly Forecast":"Recent Actuals"}</h3>{result ? <button type="button" className="fc-export" onClick={downloadForecast}>Export Excel</button> : <span>{unit}</span>}</div>
        <div className="fc-periods" role="region" tabIndex={0} aria-label="Monthly quantities"
          onKeyDown={event=>{
            const region=event.currentTarget;
            if (region.scrollWidth<=region.clientWidth || event.altKey || event.ctrlKey || event.metaKey) return;
            const step=region.querySelector("th")?.getBoundingClientRect().width ?? 80;
            const positions:Record<string,number>={ArrowLeft:region.scrollLeft-step, ArrowRight:region.scrollLeft+step, Home:0, End:region.scrollWidth};
            if (Object.prototype.hasOwnProperty.call(positions,event.key)) {
              event.preventDefault();
              region.scrollLeft=positions[event.key];
            }
          }}
          onPointerDown={event=>{
            const region=event.currentTarget;
            if (event.pointerType!=="mouse" || event.button!==0 || region.scrollWidth<=region.clientWidth) return;
            drag.current={x:event.clientX,left:region.scrollLeft};
            region.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event=>{
            if (drag.current && event.pointerType==="mouse")
              event.currentTarget.scrollLeft=drag.current.left+drag.current.x-event.clientX;
          }}
          onLostPointerCapture={()=>{drag.current=null;}}>
          <table><thead><tr>{shown.map((_,i)=><th key={i} scope="col">{displayMonth(firstShown+i,true)}</th>)}</tr></thead>
          <tbody><tr>{shown.map((v,i)=><td key={i}>{format(v)}</td>)}</tr></tbody></table></div>
      </div>
    </div>
    {result && <section className="fc-decision" aria-label="Forecast review">
      <div><h3>Model Performance</h3><strong>{model}</strong><p>{typeof benchmark==="number" ? (Math.abs(mae-benchmark)<1e-8 ? "Matched the last-month baseline" : format(Math.abs(benchmark-mae))+" "+unit+(mae<benchmark?" less":" more")+" error per month than the last-month baseline") + " · "+testPeriod : testPeriod}</p>
        {values.filter(v=>v>0).length<2 && <p>Fewer than two months have recorded sales. This estimate has little evidence for stock planning.</p>}
        {months<horizon && <p>Only the first {months} of {horizon} forecast steps were tested.</p>}
        <button type="button" onClick={()=>evidence.current?.showModal()}>View Model Comparison</button>
      </div>
      <div><h3>Inventory Planning</h3><strong>{format(future[0])} {unit} <small>· {displayMonth(lastMonth+1)}</small></strong>
        <p>{site ? "Compare forecast demand with stock at "+site+"." : "Select a single location to review its stock coverage."}</p>
        <button type="button" disabled={!site} onClick={()=>{if(site){const id=setForecastIntent({sku,site,month:nextMonth,quantity:future[0],model:result.model});navigate("/inventory-assistant/overview?forecast="+encodeURIComponent(id));}}}>Review Stock Shortages</button>
      </div>
      <dialog className="fc-dialog" ref={evidence} aria-label="Forecast model comparison" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}>
        <div><header><h2>Forecast Model Comparison</h2><button type="button" onClick={()=>evidence.current?.close()}>Close</button></header>
          <p>{sku} · {model} · {unit}</p>
          {result.routing?.map(line=><p key={line}>{line}</p>)}
          <Table compact title="Model Selection Tests" rows={result.validation}/>
          <Table compact title="Held-Out Performance" rows={result.test}/>
          <Table compact title="Held-Out Predictions" rows={result.testRows.map((r,i)=>({Month:monthName(lastMonth-months+i+1),Actual:r.Actual,Forecast:r.Forecast}))}/>
          <ul>{result.notes.map(line=><li key={line}>{line}</li>)}</ul>
        </div>
      </dialog>
    </section>}
  </>;
}

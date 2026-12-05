import { useEffect, useId, useRef, useState } from "react";
import { monthName } from "./analysis";

export function displayMonth(index: number, short = false) {
  const [year, month] = monthName(index).split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {month:"short", year:short ? "2-digit" : "numeric",timeZone:"UTC"}).format(new Date(Date.UTC(year,month-1,1)));
}

export function ForecastChart({actual, future, lastMonth, unit, horizon}:{
  actual:number[]; future:number[]; lastMonth:number; unit:string; horizon:number;
}) {
  const ref = useRef<HTMLElement>(null);
  const [width,setWidth] = useState(640);
  const [hover,setHover] = useState<number|null>(null);
  const id = useId().replace(/:/g,"");
  useEffect(()=>{
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([box])=>setWidth(Math.max(200,box.contentRect.width)));
    observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[]);
  const history = actual.slice(-24);
  const total = history.length+horizon;
  const high = Math.max(1,...history,...future);
  const scale = 10 ** Math.floor(Math.log10(high/4));
  const step = ([1,2,2.5,5,10].find(m=>m*scale >= high/4) ?? 10)*scale;
  const topTick = Math.ceil(high/step)*step;
  const left=50, right=width-12, bottom=172, top=18;
  const dx=(right-left)/total;
  const x=(i:number)=>left+(i+.5)*dx;
  const y=(v:number)=>bottom-(bottom-top)*v/topTick;
  const startMonth=lastMonth-history.length+1;
  const split=left+history.length*dx;
  const point=(i:number,v:number)=>x(i)+","+y(v);
  const demand=history.map((v,i)=>point(i,v)).join(" ");
  const forecast=future.map((v,i)=>point(history.length+i,v)).join(" ");
  const index=Math.min(hover ?? (future.length ? history.length : history.length-1),total-1);
  const observed=index<history.length;
  const value=observed ? history[index] : future[index-history.length];
  const stride=Math.max(1,Math.ceil(64/dx));
  return <figure className="fc-plot" ref={ref} aria-label="Actual & Forecast Demand">
    <figcaption><h2>Monthly Demand</h2><span className="fc-legend"><i/>Actual <i/>Forecast</span></figcaption>
    <div className="fc-chart-meta"><span>{unit} per month</span><span>{displayMonth(startMonth+index)} · {value===undefined?"Awaiting forecast":value.toLocaleString(undefined,{maximumFractionDigits:2})+" "+unit}</span></div>
    <svg viewBox={`0 0 ${width} 205`} role="img" tabIndex={0} aria-label="Actual and forecast demand by month. Use left and right arrow keys to inspect a month."
      onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();setHover(Math.min(total-1,Math.max(0,index+(e.key==="ArrowLeft"?-1:1))));}}}
      onPointerMove={e=>{const box=e.currentTarget.getBoundingClientRect();setHover(Math.max(0,Math.min(total-1,Math.floor(((e.clientX-box.left)*width/box.width-left)/dx))));}}>
      <defs><linearGradient id={id+"area"} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#88d8ba" stopOpacity=".34"/><stop offset="1" stopColor="#88d8ba" stopOpacity=".025"/></linearGradient></defs>
      <rect x={split} y={top} width={right-split} height={bottom-top} fill="#dbb76b" opacity=".08"/>
      {Array.from({length:Math.round(topTick/step)+1},(_,i)=>i*step).map(v=><g key={v}>
        <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#39473e" strokeDasharray={v?"3 5":undefined}/>
        <text x={left-8} y={y(v)+4} textAnchor="end">{Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:2}).format(v)}</text></g>)}
      <line x1={left} x2={left} y1={top} y2={bottom} stroke="#536357"/>
      <polygon points={point(0,0)+" "+demand+" "+point(history.length-1,0)} fill={`url(#${id}area)`}/>
      <polyline points={demand} fill="none" stroke="#94dabe" strokeWidth="2.8" strokeLinejoin="round"/>
      <line x1={split} x2={split} y1={top} y2={bottom} stroke="#baa16b" strokeDasharray="3 4"/>
      {future.length>0 && <polyline points={point(history.length-1,history[history.length-1])+" "+forecast} stroke="#e8bd70" strokeWidth="2.7" fill="none" strokeDasharray="6 4"/>}
      {future.map((v,i)=><circle key={i} cx={x(history.length+i)} cy={y(v)} r={3.2} fill="#e8bd70"/>)}
      {value!==undefined && <circle cx={x(index)} cy={y(value)} r="4.5" fill={observed?"#94dabe":"#e8bd70"} stroke="#18221d" strokeWidth="2"/>}
      {Array.from({length:total},(_,i)=>i).filter(i=>i%stride===0).map(i=><text key={i} x={Math.min(right-18,Math.max(left+10,x(i)))} y={bottom+22} textAnchor="middle">{displayMonth(startMonth+i,true)}</text>)}
    </svg>
    {actual.length>24 && <small>Latest 24 of {actual.length} history months shown.</small>}
  </figure>;
}

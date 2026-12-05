import { useToolSetting } from "../../platform/workspace/tool-settings";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./plot.css";

type Series = { name: string; values: number[]; dashed?: boolean; bars?: boolean; offset?: number };
const colors = ["#99d3bb", "#efbd73", "#91b9eb"];
const format = (n: number) => n.toLocaleString(undefined, { maximumSignificantDigits: 7 });

export function TrendChart({ title, labels, series, unit, period = "Month", events = [], detail, itemKey, forecastStart }: {
  forecastStart?: number; itemKey?: string; title: string; labels: string[]; series: Series[]; unit: string; period?: string;
  events?: { index: number; label: string }[]; detail?: (index: number) => ReactNode;
}) {
  const host = useRef<HTMLElement>(null);
  const id = useId();
  const [width, setWidth] = useState(680);
  const [chosen, setChosen] = useToolSetting<number | undefined>(["TrendChart.chosen", title, unit, labels[0], labels[labels.length-1], itemKey], undefined);
  const hasData = labels.length > 0 && series.length > 0;
  useEffect(() => {
    if (!host.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width) setWidth(Math.max(230, entry.contentRect.width)); });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [hasData]);
  if (!labels.length || !series.length) return null;
  let low = 0, high = 0;
  for (const s of series) for (const n of s.values) { low = Math.min(low, n); high = Math.max(high, n); }
  const raw = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find(n => n * power >= raw) ?? 10) * power;
  const min = Math.floor(low / step) * step, max = Math.max(min + step, Math.ceil(high / step) * step);
  const ticks = Array.from({length: Math.round((max-min)/step)+1}, (_, i) => min+i*step);
  const left = Math.max(period === "Date" ? 48 : 44, ...ticks.map(n => 12 + format(n).length * 7.5)), right = width - (period === "Date" ? 40 : 14);
  const bottom = 174, top = 27, span = right - left, n = labels.length;
  const x = (i: number) => left + span * (i + .5) / n;
  const y = (v: number) => bottom - (bottom - top) * (v - min) / (max - min);
  // Use a regular month interval; never squeeze an extra label beside the last tick.
  const tilted = period === "Month" && n > 1;
  const labelWidth = Math.max(...labels.map(label => label.length)) * 7;
  const spacing = (tilted ? labelWidth * .72 : labelWidth) + 18;
  const stride = Math.max(1, Math.ceil(spacing / (span / n)));
  const shown = labels.map((_, i) => i).filter(i => i % stride === 0);
  const selected = Math.min(chosen ?? forecastStart ?? 0, n-1);
  const boundary = forecastStart === undefined ? undefined : left + span * forecastStart / n;
  const valueAt = (s: Series) => s.values[selected - (s.offset ?? 0)];
  return <figure className="decision-plot" ref={host} aria-labelledby={id}>
    <figcaption id={id}>{title}</figcaption>
    <svg viewBox={`0 0 ${width} ${tilted ? 244 : 213}`} role="img" aria-label={title + ", " + unit + " by " + period.toLowerCase()}
      onPointerMove={e => { if (e.pointerType === "mouse") {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = (e.clientX-rect.left)*width/rect.width;
        if (px>=left && px<=right) setChosen(Math.min(n-1, Math.floor((px-left)*n/span)));
      } }}>
      <text x={left} y={14}>{unit}</text>
      {boundary !== undefined && <g>
        <rect x={boundary} y={top} width={right-boundary} height={bottom-top} fill="#efbd73" opacity=".055"/>
        <line x1={boundary} x2={boundary} y1={top-5} y2={bottom} stroke="#d5b681" strokeDasharray="3 4"/>
        <text x={Math.min(boundary+6,right-5)} y={15} textAnchor={right-boundary<80?"end":"start"}>Forecast starts</text>
      </g>}
      {ticks.map((v,i) => <g key={i}><line x1={left} x2={right} y1={y(v)} y2={y(v)} className={v===0?"plot-axis":"plot-grid"}/>
        <text x={left-6} y={y(v)+4} textAnchor="end">{format(v)}</text></g>)}
      <path d={`M${left} ${top}V${bottom}H${right}`} className="plot-axis" fill="none"/>
      {series.map((s,k) => <g key={s.name}>{s.bars ? s.values.map((v,i)=><rect key={i} x={x(i+(s.offset ?? 0))-span/n*.34}
        width={span/n*.68} y={Math.min(y(v),y(0))} height={Math.abs(y(v)-y(0))} fill={colors[k]}/>) :
        <><polyline points={s.values.map((v,i)=>x(i+(s.offset ?? 0))+","+y(v)).join(" ")} stroke={colors[k]} strokeDasharray={s.dashed?"7 4":undefined} strokeWidth="2.5" fill="none"/>
        {s.values.length===1 && <circle cx={x(s.offset ?? 0)} cy={y(s.values[0])} r="4" fill={colors[k]}/>}
        {valueAt(s)!==undefined && <circle cx={x(selected)} cy={y(valueAt(s))} r="4" fill={colors[k]}/>}</>}</g>)}
      {events.map((e,i)=><g key={i}><title>{e.label} · {labels[e.index]}</title>
        <path d={`M${x(e.index)} ${top}V${bottom}`} stroke="#c5bc9c" strokeDasharray="2 4"/>
        <circle cx={x(e.index)} cy={top+5} r="5" fill="#efbd73"/></g>)}
      {shown.map(i => {
        const tickX = x(i);
        const tickY = bottom + (tilted ? 13 : 20);
        return <text key={i} x={tickX} y={tickY} textAnchor={tilted ? "end" : "middle"}
          transform={tilted ? `rotate(-45 ${tickX} ${tickY})` : undefined}>{labels[i]}</text>;
      })}
    </svg>
    <div className="plot-series">{series.map((s,i)=><span key={s.name}><i style={{borderColor:colors[i], borderTopStyle:s.dashed?"dashed":"solid"}}/>{s.name}</span>)}</div>
    {!!events.length && <div className="plot-events">{events.map(e=><button type="button" key={e.index+e.label}
      onClick={()=>setChosen(e.index)}>{e.label} · {labels[e.index]}</button>)}</div>}
    <div className="plot-readout"><label>{period}<select value={selected} onChange={e=>setChosen(Number(e.target.value))}>
      {labels.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></label>
      {series.filter(s=>valueAt(s)!==undefined).map(s=><span key={s.name}>{s.name} <strong>{format(valueAt(s))} {unit}</strong></span>)}</div>
    {detail?.(selected)}
  </figure>;
}

export function TrendChart({series,title}:{series:{name:string;values:number[];color:string}[];title:string}){
 const points=series.flatMap(s=>s.values);if(!points.length)return null;
 const lo=Math.min(0,...points),hi=Math.max(1,...points),length=Math.max(...series.map(s=>s.values.length));
 const x=(i:number)=>54+i*650/Math.max(1,length-1),y=(v:number)=>178-(v-lo)/(hi-lo)*145;
 return <figure className="sc-trend"><figcaption>{title}</figcaption><svg viewBox="0 0 730 220" role="img" aria-label={title}>
 {[0,.5,1].map(f=>{const value=lo+(hi-lo)*f;return <g key={f}><line x1="54" x2="704" y1={y(value)} y2={y(value)} stroke="#496252" strokeOpacity=".45"/><text x="44" y={y(value)+4} textAnchor="end" fill="#a6bbad" fontSize="11">{value.toLocaleString(undefined,{maximumFractionDigits:0})}</text></g>;})}
 {series.map(s=><g key={s.name}><polyline points={s.values.map((v,i)=>x(i)+','+y(v)).join(' ')} fill="none" stroke={s.color} strokeWidth="2.5"/>{s.values.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color}><title>{s.name} · period {i+1}: {v.toFixed(2)}</title></circle>)}</g>)}
 <text x="54" y="204" fill="#a6bbad" fontSize="11">Period 1</text><text x="704" y="204" textAnchor="end" fill="#a6bbad" fontSize="11">Period {length}</text>
 </svg><div className="sc-chart-key">{series.map(s=><span key={s.name}><i style={{background:s.color}}/>{s.name}</span>)}</div></figure>;
}

'use client';
import {useEffect,useRef,useState} from 'react';
import type {MonthlyCumulativeSales as CumulativeSales} from '@/lib/inventory/analysis/types';
const colors=['#1d62b8','#bf660d','#217547','#8252a0','#bc4445','#757c82'];
const money=(value:number|null|undefined)=>value==null?'—':Math.round(value).toLocaleString('ja-JP')+'円';
const signed=(value:number|null)=>value===null?'—':(value>0?'+':'')+money(value);
export function MonthlyCumulativeSales({data}:{data?:CumulativeSales}){
  const hasData=Boolean(data);
  const svg=useRef<SVGSVGElement>(null),[width,setWidth]=useState(710);
  useEffect(()=>{if(!svg.current)return;const measure=()=>setWidth(Math.max(180,svg.current!.getBoundingClientRect().width));measure();const observer=new ResizeObserver(measure);observer.observe(svg.current);return ()=>observer.disconnect();},[hasData]);
  const [hidden,setHidden]=useState<string[]>([]),[selected,setSelected]=useState<number|null>(null);
  if(!data)return <section className="analysis-card"><h2 className="analysis-comparison-heading">月別累計売上推移</h2><p className="analysis-note">日別売上の集計は更新待ちです。0円という意味ではありません。</p></section>;
  const {months,day,current,prior,difference,rate,average}=data;
  const activeDay=selected??day;
  const values=months.filter(m=>!hidden.includes(m.label)).flatMap(m=>m.values.filter((n):n is number=>n!==null));
  const min=Math.min(0,...values),max=Math.max(0,...values),span=max-min||1;
  const x=(day:number)=>66+(day-1)*(width-82)/30,y=(n:number)=>218-(n-min)/span*192;
  const tint=difference===null||difference===0?'#263c35':difference>0?'#217547':'#bd3434';
  const rateTint=rate===null||rate===0?'#263c35':rate>0?'#217547':'#bd3434';
  const averageMonths=months.slice(1).filter(month=>month.values[day-1]!=null).length;
  const tiles=[['当月累計売上',money(current)],['前月同日累計売上',money(prior)],['前月同日比',signed(difference),tint],['前月同日増減率',rate===null?'—':(rate>0?'+':'')+rate.toFixed(1)+'%',rateTint],['過去5ヶ月同日平均'+(averageMonths<5?'（'+averageMonths+'/5ヶ月）':''),money(average)]];
  const choose=(clientX:number,bounds:DOMRect)=>setSelected(Math.max(1,Math.min(31,Math.round(((clientX-bounds.left)/bounds.width*width-66)/(width-82)*30)+1)));
  return <section className="analysis-card cumulative-sales" aria-label="月別累計売上推移">
    <h2 className="analysis-comparison-heading">月別累計売上推移</h2>
    <p className="analysis-note">{day}日時点の同日比較 · 販売終了日・登録売上金額基準（返品・取消を反映）</p>
    <div className="cumulative-tiles">{tiles.map(([label,value,color])=><div key={label}><span>{label}</span><strong style={{color:color??'#263c35'}}>{value}</strong></div>)}</div>
    <div className="cumulative-legend" role="group" aria-label="表示する月">{months.map((m,index)=><button key={m.label} type="button" aria-pressed={!hidden.includes(m.label)} onClick={()=>setHidden(old=>old.includes(m.label)?old.filter(label=>label!==m.label):[...old,m.label])} style={{color:colors[index],opacity:hidden.includes(m.label)?.45:1}}><span aria-hidden>━ </span>{m.label}</button>)}</div>
    <svg ref={svg} viewBox={`0 0 ${width} 252`} className="cumulative-svg" role="img" aria-label="日別の累計売上。タップ・マウス移動で同日を比較できます。" onPointerMove={event=>choose(event.clientX,event.currentTarget.getBoundingClientRect())} onClick={event=>choose(event.clientX,event.currentTarget.getBoundingClientRect())}>
      {[0,.5,1].map(f=>{const n=min+span*f;return <g key={f}><line x1="66" x2={width-16} y1={y(n)} y2={y(n)} stroke="#e0e8e2"/><text x="60" y={y(n)+4} textAnchor="end" fontSize="11" fill="#526359">{Number((n/10000).toPrecision(3)).toLocaleString('ja-JP',{maximumFractionDigits:5})}万円</text></g>;})}
      {[1,5,10,15,20,25,31].map(d=><text key={d} x={x(d)} y="244" textAnchor="middle" fontSize="12" fill="#526359">{d}日</text>)}
      <line x1={x(activeDay)} x2={x(activeDay)} y1="26" y2="218" stroke="#809188" strokeDasharray="3 3"/>
      {months.map((m,index)=>({m,index})).reverse().map(({m,index})=>{if(hidden.includes(m.label))return null;let path='',contiguous=false;m.values.forEach((v,i)=>{if(v===null){contiguous=false;return;}path+=(contiguous?' L':' M')+x(i+1)+' '+y(v);contiguous=true;});return <g key={m.label}><path d={path} fill="none" stroke={colors[index]} strokeWidth={index===0?3.5:1.7} strokeLinejoin="round"/>{m.values.map((v,i)=>v!==null&&(i===activeDay-1||(m.values[i-1]==null&&m.values[i+1]==null))?<circle key={i} cx={x(i+1)} cy={y(v)} r="3.5" fill={colors[index]}/>:null)}</g>;})}
    </svg>
    <label className="analysis-field">比較する日<select aria-label="累計売上を比較する日" value={activeDay} onChange={event=>setSelected(Number(event.target.value))}>{Array.from({length:31},(_,i)=><option key={i} value={i+1}>{i+1}日</option>)}</select></label>
    <div className="cumulative-tooltip" role="status" aria-live="polite"><strong>{activeDay}日時点の累計</strong>{months.map((m,index)=><div key={m.label} style={{color:colors[index]}}><span>{m.label}{hidden.includes(m.label)?'（非表示）':''}</span><strong>{money(m.values[activeDay-1])}</strong></div>)}</div>
    <p className="analysis-note">売上のない日は前日までの累計を維持（初日は0円）。未集計・未来日・その月にない日は「—」。凡例で線を切り替え、グラフに触れるか日付を選んで比較できます。</p>
  </section>;
}

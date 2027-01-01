import {flashView,type Flash} from '@/lib/finance/flash';

const yen=(n:number)=>n.toLocaleString('ja-JP')+'円';
export function FlashReport({report:f}:{report:Flash}){
 const v=flashView(f);
 const baseline=v.items.find(([name])=>name==='MF計上済み販管費');
 const extras=v.items.filter(x=>x!==baseline);
 return <details className="text-xs leading-5 text-slate-700">
  <summary className="cursor-pointer font-semibold text-amber-950">{f.month.replace('-','/')} 単月 · {f.final?'確定履歴と当初の見積もり':'速報の費用内訳と根拠'}</summary>
  {f.final&&<p className="mt-2">{f.final.date} 確定確認 · {f.final.evidence}　営業利益の速報との差 {yen(v.profit-v.projected)}</p>}
  <p className="mt-2">{f.asOf} 作成。{baseline?'作成時の計上済み販管費 '+yen(baseline[1])+' を除いた追加見積もりです。':'作成時の見積もりです。'}下の帳簿明細に重ねて加算しません。</p>
  {extras.map(([name,value,low,high,basis],i)=><div key={i} className="border-b border-amber-100 py-2">
   <div className="flex flex-wrap justify-between gap-x-2 font-semibold"><span>{name}</span><span>{yen(value)}</span></div>
   {low!==high&&<div className="text-right">{yen(low)} 〜 {yen(high)}</div>}
   <p className="break-words text-slate-600">{basis}</p>
  </div>)}
  <ul className="mt-2 list-disc pl-4">{f.notes.map((n,i)=><li key={i}>{n}</li>)}</ul>
 </details>;
}

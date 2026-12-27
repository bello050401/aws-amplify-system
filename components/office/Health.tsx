import type {OfficeData} from './model';
import {diagnostics} from './diagnostics';

export function Health({data,checked,offline,refresh}:{data:OfficeData;checked:number;offline:boolean;refresh:()=>void}){
 const time=(at:number)=>new Date(at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 return <details className="office-health">
  <summary>稼働状況・自己診断</summary>
  <div aria-live="polite">{offline?'通信失敗・前回の記録を表示中':checked?'最終取得 '+time(checked)+' JST':'確認中'}</div>
  <button type="button" onClick={refresh}>接続と履歴を再確認</button>
  <p>表示対象の直近40件と処理中の記録から、本日受け付けた依頼を集計。完了は社内タスクの状態です。外部操作の結果は各履歴で確認してください。</p>
  {diagnostics(data,checked||Date.now()).map(a=><article key={a.id}>
   <strong>{a.name}</strong><p>{offline?'接続未確認':a.status}</p>
   <p>本日 {a.total}件 ／ 完了 {a.done} ／ 失敗 {a.failed} ／ 要確認 {a.waiting}</p>
   <p>処理中・待機 {a.pending}件<br/>直近の完了 {a.last?time(Date.parse(a.last)):'記録なし'}</p>
  </article>)}
 </details>
}

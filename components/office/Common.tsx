import {useState,useRef} from 'react'
import {type OfficeData,type OfficeAgent} from './model'
type Props={data:OfficeData;busy:boolean;send:(action:string,fields:Record<string,unknown>)=>Promise<boolean>}
const date=(s:string)=>new Date(s).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})
export function Common({data,busy,send,error}:Props&{error:string}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [body,edit]=useState(''),[preview,show]=useState(false),[version,set]=useState([0,0]),[notice,say]=useState('')
 const admin=data.role==='ADMIN',live=data.common?.body??'',draft=data.draft
 const stale=data.version!==version[0]||(draft?.version??0)!==version[1]
 const running=data.tasks.filter(t=>t.status==='running'||t.status==='waiting_dependency')
 function open(){set([data.version,draft?.version??0]);edit(draft?.body??live);say('');show(false);dialog.current?.showModal()}
 function change(v:string){edit(v);show(false);say('')}
 async function save(publish:boolean){
  if(await send(publish?'publishRules':'draftRules',{version:version[0],draftVersion:version[1],body,confirm:publish})){
   set([version[0]+Number(publish),version[1]+1]);show(false);say(publish?'全担当に公開しました':'下書きを保存しました。まだ適用されません。')
  }
 }
 return <><button className="common-open" onClick={open}>共通マニュアル <small>{data.common?'v'+data.common.version:'未設定'}</small></button>
 <dialog className="team-dialog" ref={dialog}><header><h2>共通マニュアル</h2><button onClick={()=>dialog.current?.close()}>閉じる</button></header>
 <h3>適用中 {data.common?'v'+data.common.version:'未設定'}</h3>
 {data.common&&<small>{data.common.by} ・ {date(data.common.at)} JST</small>}<pre>{live||'共通ルールなし'}</pre>
 {admin&&<><h3>下書き</h3><textarea rows={9} aria-label="共通ルール" value={body} onChange={e=>change(e.target.value)}/>
 <button disabled={busy||stale||body.length>12000} onClick={()=>save(false)}>下書き保存</button>
 <button disabled={!draft?.version||body!==draft.body||stale} onClick={()=>show(true)}>変更を確認</button>
 {body.length>12000&&<p>共通ルールは12,000文字以内で保存してください。</p>}
 {stale&&<p>別の更新があります。編集内容を控えて開き直してください。</p>}
 {preview&&<section><h3>対象と影響</h3><p>{data.agents.map(a=>a.name).join('、')}</p>
 <p>進行中の作業は旧ルールでの更新を停止します。送信前のメールは再確認が必要です。</p>
 {running.map(t=><p key={t.id}>{t.text.slice(0,80)}</p>)}
 <h3>変更前</h3><pre>{live||'なし'}</pre><h3>変更後</h3><pre>{body||'なし'}</pre>
 <button className="office-primary" disabled={busy||stale||body!==draft?.body} onClick={()=>save(true)}>全担当に公開</button></section>}
 <p role="status">{error||notice}</p></>}
 {admin&&<details><summary>専門担当を追加</summary><form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;if(await send('addSpecialist',{version:data.version,...Object.fromEntries(new FormData(form))})){form.reset();say('担当を追加しました。')}}}><p>本人の経営分析用PCで、回答・下書きのみを行います。共通マニュアルも適用されます。</p><label>担当名<input name="name" required maxLength={24}/></label><label>得意な業務<textarea name="skills" required maxLength={300}/></label><button disabled={busy}>担当を追加</button></form></details>}
 <h3>公開履歴</h3>{data.history?.map(h=><details key={h.version}><summary>v{h.version}　{date(h.at)}　{h.by}</summary><pre>{h.body}</pre>{admin&&<button onClick={()=>{change(h.body);say('旧版を編集欄に戻しました。保存・確認・公開すると新版になります。')}}>この版を復元</button>}</details>)}
 </dialog></>
}
export function Expertise({data,busy,send,agent}:Props&{agent:OfficeAgent}){
 return <form className="team-form" onSubmit={e=>{e.preventDefault();void send('teamSettings',{...Object.fromEntries(new FormData(e.currentTarget)),agent:agent.id,version:data.version})}}>
 <h3>担当範囲</h3>{Object.entries({skills:'得意な業務',operations:'対応できる操作',exclude:'対象外',inputs:'必要な入力',outputs:'返せる成果',scope:'受付範囲'}).map(([k,v])=><label key={k}>{v}<input name={k} maxLength={300} defaultValue={agent.profile?.[k as keyof typeof agent.profile]}/></label>)}
 <h3>オフィス全体の連携</h3><select name="cooperation" defaultValue={data.cooperation||'off'}><option value="off">停止</option><option value="observe">判断の記録のみ</option><option value="active">担当間で配送</option></select>
 <label>委任の深さ<input name="depth" type="number" min={1} max={5} defaultValue={data.depth??3}/></label><label>子タスク総数<input name="count" type="number" min={1} max={20} defaultValue={data.count??10}/></label><button disabled={busy}>担当範囲と連携を保存</button></form>
}
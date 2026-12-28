'use client';
import {Health} from './Health';
import {Common,Expertise} from './Common';
import {uploadInstruction} from './upload';
import {Connections,Name,label} from './Connections';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Studio,Friend} from './Studio';
const progressText=(value="")=>value.startsWith('OFFICE_DEVELOPMENT_UNSUPPORTED')?'旧バージョンで未対応だった依頼です。':value;
import {OfficeMail} from './OfficeMail';
import {OfficeRoom,departments,brief} from './OfficeRoom';
import {statusLabel,representativeTask,type AgentId,type OfficeData,type OfficeTask} from './model';
import './office.css';
const time=(at:string)=>new Date(at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
export function Office(){
 const [checked,setChecked]=useState(0),[loadError,setLoadError]=useState(''),[poll,setPoll]=useState(0);
 const epoch=useRef(0);
 const [expanded,expand]=useState(false);
 function showTasks(){
  expand(true);setTab('tasks');
  requestAnimationFrame(()=>document.getElementById('office-task-panel')?.scrollIntoView({block:'start'}));
 }
 const [receipt,setReceipt]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const [manual,setManual]=useState<{id:AgentId;name:string;value:string;version:number}|null>(null);
 const [useChat,setUseChat]=useState(false);
 const [data,setData]=useState<OfficeData|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[tab,setTab]=useState('office'),[filter,setFilter]=useState('all'),[selected,setSelected]=useState<AgentId|null>(null),[taskId,setTaskId]=useState<string|null>(null),[settings,setSettings]=useState(false),[agentOpen,setAgentOpen]=useState(false),[collapsed,setCollapsed]=useState(false),[roomOpen,setRoomOpen]=useState(false),[mode,setMode]=useState('message'),[text,setText]=useState(''),[answer,setAnswer]=useState(''),[inventoryId,setInventoryId]=useState('');
 const [seen,setSeen]=useState<Record<string,string>>({})
 const pendingRequest=useRef<{key:string;id:string}|null>(null);
 const locked=useRef(false),mounted=useRef(true),input=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{
  mounted.current=true;
  setInventoryId(new URLSearchParams(window.location.search).get('inventoryId')??'');
  let stopped=false,controller:AbortController|undefined,timer:ReturnType<typeof setTimeout>;
  const load=async()=>{
   const tick=++epoch.current;
   const request=controller=new AbortController();
   const timeout=setTimeout(()=>request.abort(),15000);
   try{
    const response=await fetch('/api/office',{cache:'no-store',signal:request.signal});
    const value=await response.json();
    if(!response.ok)throw Error(value.error||'オフィスを読み込めませんでした');
    if(!stopped&&tick===epoch.current){setData(value);setChecked(Date.now());setLoadError('');}
   }catch(e){
    if(!stopped&&tick===epoch.current){
     setLoadError(request.signal.aborted?'応答がありません。':e instanceof Error?e.message:'通信に失敗しました');
     setData(old=>old?.choices?{...old,agents:old.agents.map(a=>a.connection?.state==='接続中'?{...a,connection:{...a.connection,state:'確認中'}}:a)}:old);
    }
   }finally{clearTimeout(timeout);if(!stopped)timer=setTimeout(load,5000)}
  };
  void load();
  return()=>{stopped=true;mounted.current=false;controller?.abort();clearTimeout(timer)};
 },[poll]);
 async function send(action:string,fields:Record<string,unknown>={}){if(locked.current)return false;locked.current=true;setBusy(true);setError('');const key=JSON.stringify({action,...fields});if(pendingRequest.current?.key!==key)pendingRequest.current={key,id:crypto.randomUUID()};try{if(action==='task'&&fields.agent==='dev'&&typeof fields.text==='string'&&fields.text.length>24000){const original=fields.text;fields={...fields,document:await uploadInstruction(original,pendingRequest.current.id,setReceipt),text:original.slice(0,200)}}const response=await fetch('/api/office',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,requestId:pendingRequest.current.id,...fields})});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'保存できませんでした');const refresh=await fetch('/api/office',{cache:'no-store'});if(!refresh.ok)throw Error('保存後の状態を確認できません。更新して確認してください。');const next=await refresh.json();if(mounted.current){epoch.current++;setData(next);setChecked(Date.now());setLoadError('');}pendingRequest.current=null;return true;}catch(e){setReceipt("");setError(e instanceof Error?e.message:'通信に失敗しました');return false;}finally{locked.current=false;if(mounted.current)setBusy(false);}}
 async function submit(e:FormEvent){e.preventDefault();if(!text.trim())return;setReceipt('');let recipient=selected;const mentions=data?.agents.filter(agent=>text.includes('@'+agent.name))??[];if(mentions.length>1){setError('仕事の主担当は1人選んでください。');return;}if(recipient&&mentions.length===1&&mentions[0].id!==recipient){setError('宛先とメンションが異なります。主担当を1人に揃えてください。');return;}if(!recipient&&mentions.length===1)recipient=mentions[0].id;if(mode==='task'&&!recipient){setError('仕事を依頼する担当を選んでください。');return;}if(await send(mode,{text:text.trim(),codex:mode==='task'&&useChat&&data?.role==='ADMIN'&&(recipient==='dev'||recipient==='analysis'),...(recipient?{agent:recipient}:{}),...(inventoryId?{inventoryId}:{})})){setReceipt(mode==='task'?'受付済み。下のタスクで進捗を確認できます。':'送信しました');setText('');setUseChat(false);}}
 const task=taskId?data?.tasks.find(item=>item.id===taskId):undefined,agent=data?.agents.find(item=>item.id===selected),editable=data?.role==='ADMIN'||data?.role==='EDITOR';
 const tasks=data?.tasks.filter(item=>filter==='waiting'?['waiting_input','waiting_approval'].includes(item.status):filter==='completed'?item.status==='completed':filter==='mine'?item.actor===data.owner:true)??[];
 function openManual(id:AgentId){
  const a=data?.agents.find(x=>x.id===id);
  if(!a||!data)return;
  setError('');setManual({id,name:a.name,value:a.manual??'',version:data.version});
  dialog.current?.showModal();
 }
 const choose=(id:AgentId)=>{setUseChat(false);setRoomOpen(false);setSelected(id);setAgentOpen(false);setTaskId(null);setSettings(false);setMode('task');setTab('office');requestAnimationFrame(()=>{if(data?.agents.find(a=>a.id===id)?.name==='広告管理担当'){document.getElementById('ad-report')?.scrollIntoView({block:'start'});return}input.current?.focus({preventScroll:true});input.current?.closest('form')?.scrollIntoView({block:'nearest'})});};
 const reports=data?.tasks.filter(t=>t.actor===data.owner&&t.agent===selected&&!t.parentId&&t.text.startsWith('【広告分析レポート】')).sort((a,b)=>b.at.localeCompare(a.at))??[]
 const report=reports.filter(t=>t.status==='completed'&&t.result?.trim()).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0]
 const refreshing=['queued','running','waiting_dependency'].includes(reports[0]?.status)
 function openReport(id:string){
  const item=data?.tasks.find(t=>t.id===id)
  if(!item||!data)return
  const key='bello:report:'+data.owner+':'+id
  try{localStorage.setItem(key,item.updatedAt)}catch{}
  setSeen(prev=>({...prev,[key]:item.updatedAt}))
  setSettings(false);setAgentOpen(false);setTaskId(id)
 }
 const detail=(!!agent&&agentOpen)||!!task||settings;
 if(!data)return <main className="office-app"><a className="office-home-link" href="/staff-app/index.html">‹ ホームに戻る</a><div className="office-loading" role="status">{error||loadError||'オフィスの扉を開いています…'}</div></main>;
 return <div className="office-app"><a className="office-home-link" href="/staff-app/index.html">‹ ホームに戻る</a><dialog className="manual-dialog" aria-labelledby="manual-title" ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}}>{manual&&<>
 <h2 id="manual-title">{manual.name}のマニュアル</h2>
 <p>担当ごとにルールを1行ずつ記入します。社内で共有されるため、パスワードや個人情報は入れないでください。</p>
 <textarea aria-label="担当のルール" placeholder="例：メールを送信する前に必ず確認を取る" maxLength={3000} rows={9} value={manual.value} readOnly={data.role!=='ADMIN'||busy} onChange={e=>setManual({...manual,value:e.target.value})}/>
 <p>回答や下書きにはこのルールを適用します。内容は承認なしで確認できます。メール送信は毎回、管理者の最終確認が必要です。</p>
 {error&&<p role="alert">{error}</p>}
 <footer><button disabled={busy} onClick={()=>dialog.current?.close()}>閉じる</button>{data.role==='ADMIN'&&<button className="office-primary" disabled={busy} onClick={async()=>{if(await send('manual',{agent:manual.id,version:manual.version,manual:manual.value}))dialog.current?.close()}}>保存する</button>}</footer>
 </>}</dialog><header className="office-header"><div><span className="office-eyebrow">BELLO / TEAM WORKSPACE</span><h1>AIオフィス <span>暮らしをつくる、仕事場。</span></h1></div><div className="office-header-actions"><span className={'office-live '+(data.paused?'is-paused':'')}>{data.paused?'一時停止中':'オフィス開室中'}</span>{data.role==='ADMIN'&&<button disabled={busy} onClick={()=>void send('pause',{paused:!data.paused})}>{data.paused?'再開する':'一時停止'}</button>}</div></header>
 <p className="office-context">{data.choices?'登録端末別に配送':data.localOnline?' 接続中':' 接続PC待ち'}　／　Gmail {data.mailReady?'送信前に毎回確認':'送信認証待ち'}</p><Connections data={data} send={send}/>{loadError&&<p role="alert" className="office-error">{loadError} 再接続中です。</p>}{error&&<p className="office-error" role="alert">{error}</p>}
 <nav className="office-mobile-tabs" aria-label="オフィスの表示">{[['office','オフィス'],['chat','会話'],['tasks','タスク']].map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>id==='tasks'?showTasks():setTab(id)}>{label}</button>)}</nav>
 <div className={'office-layout '+(detail?'has-detail':'')}><aside className="office-sidebar"><div className="office-room-link"><span>⌂</span><div><strong>BELLOのオフィス</strong><small>みんなの仕事場</small></div></div>{departments(data.agents).map(({name,members})=><div key={name}><p className="office-section-label">{name}</p>{members.map(item=>{const current=representativeTask(data.tasks,item.id);return <div key={item.id} className={selected===item.id?"agent-card chosen":"agent-card"}><button className={'office-agent-link '+(selected===item.id?'selected':'')} onClick={()=>choose(item.id)}><span className={'office-avatar '+item.id}>{item.avatar||'◉'}</span><span><strong><Name a={item}/></strong><span className="office-duty">{brief(item)}</span><small>{current?statusLabel[current.status]:'待機中'}</small></span></button>{selected===item.id&&<button className="manual-link" onClick={()=>openManual(item.id)}>マニュアル</button>}</div>;})}</div>)}<Common data={data} busy={busy} send={send} error={error}/><p className="office-section-label">仕事の記録</p>{[['all','すべてのタスク'],['mine','自分の依頼'],['waiting','確認待ち'],['completed','完了履歴']].map(([id,label])=><button className={'office-filter '+(filter===id?'selected':'')} key={id} onClick={()=>{setFilter(id);showTasks();}}>{label}{id==='waiting'&&<span>{data.tasks.filter(item=>['waiting_input','waiting_approval'].includes(item.status)).length}</span>}</button>)}{data.role==='ADMIN'&&<button className="office-filter office-settings" onClick={()=>{setSettings(true);setTaskId(null);}}>⚙ 管理設定</button>}{data.role==='ADMIN'&&<Health data={data} checked={checked} offline={!!loadError} refresh={()=>setPoll(n=>n+1)}/>}</aside>
 <main className="office-main"><section className={'office-room-section mobile-'+(tab==='office'?'visible':'hidden')}><div className="office-section-heading"><h2>今日のオフィス</h2><button onClick={()=>setCollapsed(!collapsed)} aria-expanded={!collapsed}>{collapsed?'部屋を開く':'部屋をたたむ'}</button></div>{!collapsed&&<OfficeRoom openReport={openReport} viewer={String(data.owner)} seen={seen} agents={data.agents} tasks={data.tasks} paused={data.paused} select={choose} selected={selected}/>}</section>
 {agent?.name==='広告管理担当'&&<section id="ad-report" className="office-conversation mobile-visible" style={{scrollMarginTop:90,minWidth:0}}>
 <div className="office-section-heading"><h2>広告分析レポート</h2><button type="button" disabled={busy||refreshing||data.paused} onClick={()=>send('task',{agent:agent.id,text:'【広告分析レポート】社内閲覧専用。取得できた最新実績から無料CTR、広告費、購入売上、購入ROAS・CPA、改善案を整理。期間と出典を記し未取得は明記。広告の変更・配信・外部送信禁止。'})}>{refreshing?'分析中…':'分析を更新する'}</button></div>
 {reports[0]?.status==='failed'&&<p role="alert">分析に失敗しました。前回の結果を保持しています。</p>}
 {report?<><time dateTime={report.updatedAt}>{new Date(report.updatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} 作成</time><div style={{whiteSpace:'pre-wrap',lineHeight:1.8,overflowWrap:'anywhere',marginTop:12}}>{report.result}</div></>:<p>{refreshing?'分析結果を待っています。':'まだレポートがありません。'}</p>}
 </section>}
 {(agent||roomOpen||inventoryId)&&<form className="office-composer addressed" onSubmit={submit}>
 {agent&&<div className="office-to"><h2 aria-live="polite">{agent.avatar} <Name a={agent}/>に仕事を依頼する</h2><div><button type="button" onClick={()=>openManual(agent.id)}>マニュアル</button> <button type="button" onClick={()=>setAgentOpen(true)}>担当の詳細</button></div></div>}<div className="office-composer-top"><select aria-label="宛先の担当AI" value={selected??''} onChange={e=>{setUseChat(false);setRoomOpen(!e.target.value);setSelected((e.target.value||null) as AgentId|null);setMode(e.target.value?'task':'message')}}><option value="">部屋のみんなへ</option>{data.agents.map(a=><option key={a.id} value={a.id}>{a.name}{label(a)}</option>)}</select></div>{inventoryId&&<p className="office-context">商品を指定中：{inventoryId} <button type="button" onClick={()=>setInventoryId('')}>解除</button></p>}<textarea ref={input} aria-label="相談・依頼の内容" placeholder={mode==='task'?(agent?agent.name+'に依頼する内容を入力してください':'上で担当を選んでください'):'部屋にメッセージを残す… @担当名で宛先を指定できます'} value={text} onChange={e=>{setText(e.target.value);setReceipt('')}}  rows={3} disabled={!editable||busy}/><div role="status" className="office-context">{error||receipt||(text.length?text.length.toLocaleString()+'文字':'')}</div>{!data.choices&&mode==='task'&&data.role==='ADMIN'&&(agent?.id==='dev'||agent?.id==='analysis')&&<label className="office-route"><input type="checkbox" checked={useChat} onChange={e=>setUseChat(e.target.checked)}/> 今回の依頼をChatGPTに渡す（Codex）<small>依頼文・マニュアル{agent.id==='analysis'?'・集計資料':''}を共有。契約の利用枠を使います。</small></label>}<div className="office-composer-bottom"><span>{agent?.id==='dev'&&mode==='task'?'修正依頼は検証後に自動で公開します。メール送信前には必ず確認します。':'送信内容は仕事の記録として残ります。'}</span><button className="office-primary" disabled={busy||!editable||!text.trim()||(mode==='task'&&!selected)}>{busy?'送信中…':mode==='task'?(agent?agent.name+'に依頼する ↗':'仕事を依頼する ↗'):'メッセージを送る ↗'}</button></div>{!editable&&<p>このアカウントは閲覧のみ利用できます。</p>}</form>}
 <section className={'office-conversation mobile-'+(tab==='chat'?'visible':'hidden')}><div className="office-section-heading"><h2>部屋の会話</h2><button onClick={()=>{setSelected(null);setAgentOpen(false);setRoomOpen(true);setMode('message');requestAnimationFrame(()=>input.current?.focus())}}>部屋に投稿する</button></div><div className="office-message-list" aria-live="polite">{data.messages.length===0?<div className="office-empty"><span>☕</span><strong>ここから、今日の仕事を。</strong><p>部屋に投稿するか、担当を選んで仕事を依頼できます。</p></div>:data.messages.map(message=><article className="office-message" key={message.id}><div><strong>{message.actor===data.owner?'あなた':message.actor}</strong><time>{time(message.at)}</time></div><p>{message.text}</p></article>)}</div></section>
 <section id="office-task-panel" className={'office-task-section mobile-'+(tab==='tasks'?'visible':'hidden')}><h2><button className="task-toggle" aria-expanded={expanded} onClick={()=>expand(!expanded)}>タスク <small>{tasks.length}件</small><span>{expanded?'閉じる ▲':'開く ▼'}</span></button></h2>{expanded&&<><div className="office-section-heading"><select aria-label="タスクの絞り込み" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">すべて</option><option value="mine">自分の依頼</option><option value="waiting">確認待ち</option><option value="completed">完了履歴</option></select></div><p className="office-muted">タスクを選ぶと、進捗と担当間の連携を確認できます。</p>{tasks.length===0?<p className="office-empty">この条件のタスクはありません。</p>:<div className="office-task-list">{tasks.map(item=><button className="office-task" key={item.id} onClick={()=>openReport(item.id)}><span className={'office-status '+item.status}>{statusLabel[item.status]}</span><strong>{item.text}</strong><small>{data.agents.find(a=>a.id===item.agent)?.name} · {time(item.at)}</small><span className="office-task-progress">{progressText(item.progress)||'進捗の報告を待っています'}</span>{item.parentId&&<small>引き継ぎタスク</small>}</button>)}</div>}</>}</section>

 </main>
 {detail&&<aside key={taskId??"settings"} className="office-detail" aria-label="選択した担当・タスクの詳細"><button className="office-close" aria-label="詳細を閉じる" onClick={()=>{setSelected(null);setTaskId(null);setSettings(false);}}>×</button>{settings?<OfficeSettings data={data} busy={busy} send={send}/>:task?<><span className={'office-status '+task.status}>{statusLabel[task.status]}</span><h2>{task.text}</h2>{task.commonVersion!==undefined&&<p>適用時の共通版 v{task.commonVersion} ／ 個別版 v{task.individualVersion}</p>}{task.deadline&&<p>回答期限　{new Date(task.deadline).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} JST</p>}{task.responsible&&<p>現在の責任担当　{data.agents.find(a=>a.id===task.responsible)?.name??'未確認'}</p>}<TaskCoordination task={task} data={data} open={openReport}/><p className="office-muted">{data.agents.find(a=>a.id===task.agent)?.name} · {time(task.at)}</p><p>{progressText(task.progress)||'進捗の報告を待っています'}</p>{task.inventoryId&&<a href={'/inventory/'+encodeURIComponent(task.inventoryId)}>対象商品を開く ↗</a>}{task.manualSnapshot&&<section className="office-result"><h3>実行時のマニュアル</h3><p>{task.manualSnapshot}</p></section>}{task.result&&<section className="office-result"><h3>成果・報告</h3>{task.agent==='dev'&&task.result.startsWith('内装プレビュー「')&&<div className={'office-preview '+(task.result.startsWith('内装プレビュー「夕')?'dusk':task.result.startsWith('内装プレビュー「新緑')?'mint':'forest')}><Studio/>{[0,1,2].map(i=><Friend key={i} i={i}/>)}</div>}<p>{task.result}</p>{task.status==='completed'&&data.role==='ADMIN'&&!task.readOnly&&<OfficeMail key={task.id+task.updatedAt} task={task} ready={!!data.mailReady} send={send}/>}</section>}{task.error&&<p className="office-error">{task.error}</p>}<h3>作業の記録</h3><ol className="office-events">{task.events.map((event,index)=><li key={index}><time>{time(event.at)}</time><p>{progressText(event.text)}</p></li>)}</ol>{editable&&<><textarea aria-label="タスクへの回答・補足" placeholder="確認事項への回答・追加情報" value={answer} onChange={e=>setAnswer(e.target.value)} rows={3}/><div className="office-task-actions">{task.status==='waiting_input'&&<button className="office-primary" disabled={busy||!answer.trim()} onClick={async()=>{if(await send('answer',{id:task.id,updatedAt:task.updatedAt,text:answer}))setAnswer('');}}>回答して続ける</button>}{task.status==='waiting_approval'&&data.role==='ADMIN'&&<><button className="office-primary" disabled={busy} onClick={()=>void send('approve',{id:task.id,updatedAt:task.updatedAt})}>内部成果を承認</button><button disabled={busy||!answer.trim()} onClick={()=>void send('reject',{id:task.id,updatedAt:task.updatedAt,text:answer})}>理由を添えて差し戻す</button></>}{task.status==='failed'&&<button disabled={busy} onClick={()=>void send('retry',{id:task.id,updatedAt:task.updatedAt})}>再試行を依頼</button>}{['queued','running','waiting_input','waiting_approval','waiting_dependency'].includes(task.status)&&<button disabled={busy} onClick={()=>void send('cancel',{id:task.id,updatedAt:task.updatedAt})}>停止を依頼</button>}{task.status==='completed'&&<label>別の担当に引き継ぐ<select aria-label="引き継ぎ先" defaultValue="" disabled={busy} onChange={e=>{if(e.target.value)void send('handoff',{id:task.id,updatedAt:task.updatedAt,agent:e.target.value,text:answer||task.text});}}><option value="">担当を選択</option>{data.agents.filter(a=>a.id!==task.agent).map(a=><option key={a.id} value={a.id}>{a.name}{label(a)}</option>)}</select></label>}</div></>}</>:agent?<><span className={'office-avatar large '+agent.id}>{agent.avatar||'◉'}</span><h2><Name a={agent}/></h2><p className="office-muted">{agent.id==='dev'?'開発・調査・改善':agent.id==='analysis'?'経営分析・提案':'商品説明・出品準備'}</p><h3>現在の仕事</h3><p>{representativeTask(data.tasks,agent.id)?.text??'新しい仕事を待っています。'}</p><p>共通版 v{data.common?.version??0} ／ 個別版 v{agent.manualVersion??0}</p>{agent.connection?.device&&<p>{agent.id==='dev'?agent.connection.name+'の指定PC／':''}ChatGPT（Codex） · {agent.connection.device} · 待機 {agent.connection.count??0}件<br/>最終応答 {agent.connection.last?new Date(agent.connection.last).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST':'未確認'}</p>}{data.role==='ADMIN'&&<Expertise key={agent.id} agent={agent} data={data} busy={busy} send={send}/>}<h3>管理する社員</h3><p className="office-muted">{agent.manager||'未設定'}</p><h3>担当の知識</h3><p>{agent.knowledge||'まだ登録されていません。'}</p><button className="office-primary" disabled={!editable} onClick={()=>{setMode('task');setTab('chat');setAgentOpen(false);requestAnimationFrame(()=>input.current?.focus());}}>この担当に仕事を依頼</button><p className="office-muted">メールは完成した成果から作成し、送信前に毎回確認します。</p></>:null}</aside>}
 </div></div>;
}
function TaskCoordination({task,data,open}:{task:OfficeTask;data:OfficeData;open:(id:string)=>void}){
 const name=(item:OfficeTask|undefined)=>data.agents.find(a=>a.id===item?.agent)?.name||'担当未確認';
 const parent=data.tasks.find(t=>t.id===task.parentId&&t.id!==task.id&&t.actor===task.actor);
 const children=data.tasks.filter(t=>t.parentId===task.id&&t.id!==task.id&&t.actor===task.actor);
 const external=!!task.decision&&['consult','delegate','transfer'].includes(task.decision.action);
 const relations:{key:string;from?:OfficeTask;to?:OfficeTask}[]=[];
 if(task.parentId)relations.push({key:'parent',from:parent,to:task});
 for(const child of children)relations.push({key:child.id,from:task,to:child});
 if((task.childId&&!children.some(t=>t.id===task.childId))||(external&&!task.childId&&!children.length)){
  relations.push({key:'unconfirmed-child',from:task});
 }
 if(!relations.length)return null;
 const next=(from:OfficeTask|undefined,to:OfficeTask|undefined)=>{
  if(!from||!to)return '未確認（閲覧できる関連タスクの情報が不足しています）';
  if(from.childId&&from.childId!==to.id)return '未確定（依頼元は別の関連タスクを参照しています）';
  if(from.status==='completed'&&to.status==='completed')return 'なし（連携完了）';
  if(['completed','failed','cancelled'].includes(from.status))return '未確定（依頼元の状態を確認してください）';
  if(from.status==='waiting_input')return '依頼者の回答待ち（'+name(from)+'）';
  if(from.status==='waiting_approval')return '管理者の承認待ち（'+name(from)+'）';
  if(from.status==='queued'||from.status==='running'){
   return ['completed','failed','cancelled'].includes(to.status)?name(from)+'（依頼元が対応）':'未確定（関連タスクの進捗を確認してください）';
  }
  if(to.status==='completed')return name(from)+'（依頼先の成果を確認待ち）';
  if(to.status==='waiting_input')return '依頼者の回答待ち（'+name(to)+'）';
  if(to.status==='waiting_approval')return '管理者の承認待ち（'+name(to)+'）';
  if(to.status==='queued'||to.status==='running')return name(to)+'（依頼先が対応）';
  return '未確定（依頼先の関連依頼・停止状況を確認してください）';
 };
 return <section className="office-result"><h3>担当間の連携</h3>{relations.map(({key,from,to})=>{
  // A parent's latest decision may describe another child, so do not reuse it for older requests.
  const decision=from&&(!to||from.childId===to.id)?from.decision:undefined;
  return <div key={key}>
   <p><strong>{name(from)} → {name(to)}</strong></p>
   <p>判断理由：{decision?.reason.trim()||'未確認（この依頼の判断理由を確認できません）'}</p>
   <p>期待成果：{decision?.expected.trim()||'未確認（この依頼の期待成果を確認できません）'}</p>
   <p>進捗：依頼元 {from?statusLabel[from.status]:'未確認'} ／ 依頼先 {to?statusLabel[to.status]:'未確認'}</p>
   <p>次の担当：{next(from,to)}</p>
   {from&&from.id!==task.id&&<button onClick={()=>open(from.id)}>元のタスクを開く</button>}
   {to&&to.id!==task.id&&<button onClick={()=>open(to.id)}>依頼先のタスクを開く</button>}
  </div>;
 })}</section>;
}
function OfficeSettings({data,busy,send}:{data:OfficeData;busy:boolean;send:(action:string,fields:Record<string,unknown>)=>Promise<boolean>}){const [id,setId]=useState<AgentId>('dev'),[saved,setSaved]=useState(false);const agent=data.agents.find(a=>a.id===id);if(!agent)return null;return <><h2>オフィスの管理</h2><p className="office-muted">接続・権限の範囲内で担当を設定します。</p><p className="office-muted">自動分析コメント：本日 {data.usedToday??0}回 / 上限 {data.dailyCalls??0}回。実行には管理者の許可とサーバー予算設定が必要です。</p><p className="office-muted">あなたのユーザーID：{String(data.owner)}</p><select aria-label="設定する担当" value={id} onChange={e=>{setId(e.target.value as AgentId);setSaved(false);}}>{data.agents.map(a=><option key={a.id} value={a.id}>{a.name}{label(a)}</option>)}</select><form key={id} className="office-settings-form" onSubmit={async e=>{e.preventDefault();const values=new FormData(e.currentTarget);setSaved(await send('settings',{agent:id,name:values.get('name'),avatar:values.get('avatar'),manager:values.get('manager'),knowledge:values.get('knowledge'),...(values.get('dailyCalls')!==''?{dailyCalls:Number(values.get('dailyCalls'))}:{})}));}}><label>名前<input name="name" required defaultValue={agent.name} maxLength={60}/></label><label>アバター（文字・絵文字）<input name="avatar" defaultValue={agent.avatar} maxLength={8}/></label><label>管理する社員のユーザーID<input name="manager" defaultValue={agent.manager}/></label><label>担当固有の知識<textarea name="knowledge" rows={6} defaultValue={agent.knowledge} maxLength={20000}/></label><label>1日の自動分析コメント上限<input type="number" name="dailyCalls" min="0" max="50" defaultValue={data.dailyCalls??0}/></label><small>0は自動分析コメントを停止します。データ抽出・根拠に基づく下書きは利用できます。上限はAI接続と予算設定の範囲で適用されます。</small><button className="office-primary" disabled={busy}>設定を保存</button>{saved&&<p role="status">保存しました。</p>}</form></>;}

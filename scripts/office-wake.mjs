export const cached=(entry,now)=>entry?.info.state==='ready'&&now-entry.at<15000?entry.info:null
export const interval=(running,ready)=>running?15000:ready?1000:5000
export function pcResult({answer,uiCalls}){
 answer=answer.trim().replace(/^[#*`\s]*(DONE|BLOCKED)\b[*`：:\s]+/,'$1 ')
 const success=uiCalls>=2&&/^DONE\s+\S/.test(answer.trim())
 return {success,body:success?answer.trim().replace(/^DONE\s+/,''):
  'PC操作の完了を確認できません。'+(/^BLOCKED\s/.test(answer)?answer.slice(7):'操作履歴と現在の状態を照合してください。')}
}
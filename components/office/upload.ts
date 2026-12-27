export async function uploadInstruction(text:string,requestId:string,progress:(s:string)=>void){
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('')
 let i=0,count=0
 while(i<text.length){
  let end=Math.min(text.length,i+24000)
  if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--
  const part=text.slice(i,end)
  progress('指示書を送信中 '+Math.round(i*100/text.length)+'%')
  const r=await fetch('/api/office',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'documentPart',agent:'dev',requestId,part,index:count,hash})})
  if(!r.ok)throw Error('指示書を保存できませんでした。本文は残っています。再送してください。')
  count++;i=end
 }
 progress('全文を照合中')
 return {hash,count,size:text.length}
}
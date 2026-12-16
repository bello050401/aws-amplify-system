import {financeAllowed,parseSnapshot,type FinanceRecord,type FinanceView} from './model';
import {bridgePostHeaderFailure} from '../listing/mercariBridge/postGuard';
type Session={ok:true;owner:string;role:string}|{ok:false;error:string;status:number};
export function financeHandlers(deps:{session:()=>Promise<Session>;read:()=>Promise<FinanceView>;save:(version:string|null,input:unknown,owner:string)=>Promise<FinanceRecord>;publicOrigin?:string}){
 const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 async function access(){const s=await deps.session();return !s.ok?{response:reply({error:s.error},s.status)}:!financeAllowed(s.role)?{response:reply({error:'FORBIDDEN'},403)}:{session:s};}
 return {GET:async()=>{const auth=await access();if(auth.response)return auth.response;try{return reply({owner:auth.session!.owner,...await deps.read()});}catch{return reply({error:'FINANCE_UNAVAILABLE'},503);}},POST:async(request:Request)=>{
 const auth=await access();if(auth.response)return auth.response;
 if(bridgePostHeaderFailure({origin:request.headers.get('origin'),requestOrigin:new URL(request.url).origin,configuredPublicOrigin:deps.publicOrigin,contentType:request.headers.get('content-type'),hasNextAction:request.headers.has('next-action')})||request.headers.get('sec-fetch-site')==='cross-site')return reply({error:'ORIGIN_REJECTED'},403);
 let value:{expectedVersion:string|null;snapshot:unknown};
 try{const reader=request.body?.getReader();if(!reader)throw Error();let size=0;const chunks:Uint8Array[]=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>262144){await reader.cancel();return reply({error:'TOO_LARGE'},413);}chunks.push(value);}value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||Object.keys(value).sort().join()!=='expectedVersion,snapshot'||!(value.expectedVersion===null||typeof value.expectedVersion==='string'&&/^[a-f0-9-]{36}$/.test(value.expectedVersion)))throw Error();value.snapshot=parseSnapshot(value.snapshot);}catch{return reply({error:'INVALID_SNAPSHOT'},422);}
 try{const record=await deps.save(value.expectedVersion,value.snapshot,auth.session!.owner);return reply({owner:auth.session!.owner,version:record.version,record});}catch(e){const conflict=e instanceof Error&&e.message==='VERSION_CONFLICT';return reply({error:conflict?'VERSION_CONFLICT':'WRITE_RESULT_UNKNOWN',message:conflict?'最新の内容を再取得してください。':'保存結果を再取得して確認してください。確認前に再保存しないでください。'},conflict?409:503);}
 }};
}

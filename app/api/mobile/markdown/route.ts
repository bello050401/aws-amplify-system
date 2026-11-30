import {NextResponse} from 'next/server';
import {requireMobileFeature} from '@/lib/mobile/session';
import {loadMarkdown,refreshMarkdownCatalog,validMarkdownRequest} from '@/lib/listing/markdownServer';
import {enqueueMarkdown,markdownJobForActor,markdownJobsForActor,MarkdownRequestRejected} from '@/lib/listing/markdownQueue';
import {readPublicMarkdownPrice} from '@/lib/listing/markdownPublicPriceServer';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const writesEnabled=()=>process.env.BELLO_MOBILE_WRITES_ENABLED==='true';
export async function GET(request:Request){
 const session=await requireMobileFeature('ecListing');
 if(!session.ok)return NextResponse.json({error:session.error},{status:session.status,headers});
 const publicId=new URL(request.url).searchParams.get('publicPrice');
 if(publicId!==null){
  if(!session.owner||request.headers.get('sec-fetch-site')==='cross-site')return NextResponse.json({error:'ログインしてください。'},{status:403,headers});
  try{return NextResponse.json(await readPublicMarkdownPrice(session.owner,publicId),{headers});}
  catch(error){return NextResponse.json({error:error instanceof Error?error.message:'公開価格を取得できませんでした。'},{status:422,headers});}
 }
 try{const url=new URL(request.url);if(url.searchParams.has('jobs'))return NextResponse.json(await markdownJobsForActor(session.owner),{headers});const jobId=url.searchParams.get('jobId');if(jobId){if(!/^[-a-zA-Z0-9_]{8,110}$/.test(jobId))return NextResponse.json({error:'受付番号を確認してください。'},{status:422,headers});return NextResponse.json(await markdownJobForActor(session.owner,jobId),{headers});}const data=await loadMarkdown(session.role);return NextResponse.json({...data,canEdit:data.canEdit&&writesEnabled()},{headers});}
 catch{return NextResponse.json({error:'値下げ一覧を取得できませんでした。再読み込みしてください。'},{status:503,headers});}
}
export async function POST(request:Request){
 const session=await requireMobileFeature('ecListing');
 if(!session.ok)return NextResponse.json({error:session.error},{status:session.status,headers});
 const origin=request.headers.get('origin'),expectedOrigin=process.env.BELLO_MOBILE_PUBLIC_ORIGIN||new URL(request.url).origin;
 if(session.role==='VIEWER'||!writesEnabled()||request.headers.get('x-bello-mobile')!=='1'||request.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==expectedOrigin)
  return NextResponse.json({error:'変更する権限がありません。'},{status:403,headers});
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return NextResponse.json({error:'入力内容を確認してください。'},{status:422,headers});
 let body:unknown;
 try{
  if(!request.body)throw Error();const reader=request.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>30000){await reader.cancel();throw Error();}chunks.push(part.value);}}
  finally{reader.releaseLock();}
  body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 }catch{return NextResponse.json({error:'入力内容を確認してください。'},{status:422,headers});}
 if(body&&typeof body==='object'&&'refreshCatalog'in body&&body.refreshCatalog===true){
  try{await refreshMarkdownCatalog(session.role);return NextResponse.json({ok:true},{headers});}
  catch{return NextResponse.json({error:'eコンビニの出品情報を取得できませんでした。少し待ってから再試行してください。'},{status:503,headers});}
 }
 if(!validMarkdownRequest(body))return NextResponse.json({error:'一度に50件まで選択してください。'},{status:422,headers});
 try{return NextResponse.json(await enqueueMarkdown(session.owner,body,(await loadMarkdown(session.role)).items),{headers});}
 catch(error){return NextResponse.json({error:error instanceof Error?error.message:'保存できませんでした。'},{status:error instanceof MarkdownRequestRejected?422:503,headers});}
}

import {NextResponse} from 'next/server';
import {requireMobileFeature} from '@/lib/mobile/session';
import {importWholesaleSelection} from '@/lib/listing/wholesaleSelectionServer';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
export async function POST(request:Request){
 const session=await requireMobileFeature('ecListing');if(session.ok&&session.role!=='ADMIN')return new Response(null,{status:403});if(!session.ok)return NextResponse.json({error:session.error},{status:session.status,headers});
 const origin=request.headers.get('origin'),expected=process.env.BELLO_MOBILE_PUBLIC_ORIGIN||new URL(request.url).origin;
 if(session.role==='VIEWER'||request.headers.get('x-bello-mobile')!=='1'||request.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==expected)return NextResponse.json({error:'受付記録を保存する権限がありません。'},{status:403,headers});
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return NextResponse.json({error:'受付記録を確認してください。'},{status:422,headers});
 try{if(!request.body)throw Error();const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>200000){await reader.cancel();throw Error();}chunks.push(part.value);}}finally{reader.releaseLock();}const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));return NextResponse.json(await importWholesaleSelection(session.role,session.owner,body),{headers});}
 catch{return NextResponse.json({error:'元の受付記録をサーバーで確認できませんでした。端末の選択記録は保持しています。'},{status:503,headers});}
}

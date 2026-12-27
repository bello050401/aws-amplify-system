import {poll} from '@/lib/office/devices';
export async function POST(req:Request){
 try{
  if(req.headers.has('origin')||req.headers.get('content-type')!=='application/json')throw Error();
  return Response.json(await poll(await req.text(),req.headers.get('x-office-signature')||''),{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({stop:true},{status:403})}
}
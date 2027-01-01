import {turnoverAdmin,reply} from '@/lib/inventory/turnover/api';
import {loadMonth,validMonth} from '@/lib/inventory/turnover/monthlyStore';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 if(!await turnoverAdmin())return reply({error:'forbidden'},403);
 const month=new URL(request.url).searchParams.get('month')??'';
 if(!validMonth(month))return reply({error:'invalid_month'},400);
 try{return reply(await loadMonth(month));}catch{return reply({error:'unavailable'},503);}
}

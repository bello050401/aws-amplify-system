import {NextResponse} from 'next/server';
import {requireMobileFeature} from '@/lib/mobile/session';
import {validMonth,loadMonth} from '@/lib/inventory/turnover/monthlyStore';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=30;
const headers={'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'};

/** Read-only compact report. Authorization precedes all data reads. */
export async function GET(request:Request) {
  const session=await requireMobileFeature('sales');
  if(!session.ok)return NextResponse.json({error:session.error},{status:session.status,headers});
  if(session.role!=='ADMIN')return NextResponse.json({error:'FORBIDDEN'},{status:403,headers});
  const month=new URL(request.url).searchParams.get('month')??'';
  if(!validMonth(month))return NextResponse.json({error:'INVALID_MONTH'},{status:400,headers});
  try{return NextResponse.json({owner:session.owner,report:await loadMonth(month)},{headers});}
  catch{return NextResponse.json({error:'UNAVAILABLE'},{status:503,headers});}
}

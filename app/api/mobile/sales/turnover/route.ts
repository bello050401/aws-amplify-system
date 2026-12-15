import {NextResponse} from 'next/server';
import {requireMobileFeature} from '@/lib/mobile/session';
import {loadMobileTurnoverReport} from '@/lib/inventory/turnover/reportService';
import {TurnoverReportUnavailable} from '@/lib/inventory/turnover/reportServiceCore';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=30;
const headers={'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'};

/** Read-only compact report. Authorization always precedes settings/source reads or calculation. */
export async function GET(request:Request) {
  const session=await requireMobileFeature('sales');
  if(!session.ok)return NextResponse.json({error:session.error},{status:session.status,headers});
  if(session.role!=='ADMIN')return NextResponse.json({error:'FORBIDDEN'},{status:403,headers});
  const params=new URL(request.url).searchParams;
  const offset=params.get('stockOffset')??'0',limit=params.get('stockLimit')??'1000';
  const snapshot=params.get('snapshotToken');
  const view=params.get('view');
  if([...params.keys()].some(k=>!['stockOffset','stockLimit','snapshotToken','view'].includes(k))||
    params.getAll('view').length>1||(view!==null&&view!=='actuals')||
    params.getAll('stockOffset').length>1||params.getAll('stockLimit').length>1||
    params.getAll('snapshotToken').length>1||(snapshot!==null&&!/^[a-f0-9]{64}$/.test(snapshot))||
    !/^\d{1,7}$/.test(offset)||!/^\d{1,4}$/.test(limit)||Number(limit)<1||Number(limit)>1000)
    return NextResponse.json({error:'INVALID_TURNOVER_REQUEST'},{status:422,headers});
  try {
    const report=await loadMobileTurnoverReport(session.owner,Number(offset),Number(limit),view==='actuals');
    if(snapshot!==null&&snapshot!==report.snapshot.token)
      return NextResponse.json({error:'TURNOVER_SNAPSHOT_CHANGED'},{status:409,headers});
    return NextResponse.json(report,{headers});
  } catch(error) {
    if(error instanceof TurnoverReportUnavailable&&error.message==='INVALID_PAGE')
      return NextResponse.json({error:'INVALID_TURNOVER_REQUEST'},{status:422,headers});
    return NextResponse.json({error:'TURNOVER_UNAVAILABLE'},{status:503,headers});
  }
}

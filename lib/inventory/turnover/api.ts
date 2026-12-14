import 'server-only';
import {getAnalysisAccess} from '../analysis/server';

export async function turnoverAdmin() {
  const session=await getAnalysisAccess();
  return session?.role==='ADMIN' && session.owner ? session.owner : null;
}

export function reply(data:unknown,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}

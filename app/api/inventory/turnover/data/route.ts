import {reply,turnoverAdmin} from '@/lib/inventory/turnover/api';
import {loadTurnoverData} from '@/lib/inventory/turnover/companyData';

export const dynamic='force-dynamic';
export async function GET() {
  if (!await turnoverAdmin()) return reply({error:'forbidden'},403);
  try {return reply(await loadTurnoverData());}
  catch {return reply({error:'data_unavailable'},503);}
}

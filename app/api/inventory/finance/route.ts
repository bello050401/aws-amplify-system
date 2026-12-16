import {getMobileSession} from '@/lib/mobile/session';
import {readFinance,importFinance} from '@/lib/finance/store';
import {financeHandlers} from '@/lib/finance/http';
export const dynamic='force-dynamic';
const handlers=financeHandlers({session:getMobileSession,read:readFinance,save:importFinance,publicOrigin:process.env.BELLO_MOBILE_PUBLIC_ORIGIN||process.env.MERCARI_BRIDGE_PUBLIC_ORIGIN});
export const GET=handlers.GET;
export const POST=handlers.POST;

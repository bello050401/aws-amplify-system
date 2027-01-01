import {validateFlash} from '../../../lib/finance/flash';
import {matching} from '../../../lib/finance/closing';
import {parseSnapshot, type FinanceView} from '../../../lib/finance/model';

// Finance is never persisted in the inventory/offline cache.
export function readFinanceEnvelope(raw:unknown,owner:string):FinanceView {
 const value=raw as FinanceView&{owner?:string};
 if(!value||value.owner!==owner)throw Error('FINANCE_OWNER_MISMATCH');
 if(value.record===null){if(value.version!==null)throw Error('FINANCE_INVALID_RESPONSE');return {version:null,record:null};}
 const record=value.record;
 if(!record||typeof record.version!=='string'||!record.version||record.version!==value.version||typeof record.importedAt!=='string'||!Number.isFinite(Date.parse(record.importedAt))||typeof record.importedBy!=='string'||!record.importedBy)throw Error('FINANCE_INVALID_RESPONSE');
 return {flashes:validateFlash(value.flashes??[]),flashUnavailable:value.flashUnavailable,...(value.supplement?{supplement:matching(value.supplement,record.snapshot)}:{}),version:record.version,record:{...record,snapshot:parseSnapshot(record.snapshot)}};
}

import {randomUUID} from 'node:crypto';
import {parseSnapshot,type FinanceRecord} from './model';
export const FINANCE_PREFIX='knowledge/management-finance/';
export const FINANCE_CURRENT=FINANCE_PREFIX+'current.json';
export interface FinanceStorage {read:()=>Promise<{record:FinanceRecord|null;etag:string|null}>;put:(key:string,record:FinanceRecord,condition:{etag?:string;create?:boolean})=>Promise<void>}
export async function saveFinance(adapter:FinanceStorage,expectedVersion:string|null,input:unknown,owner:string):Promise<FinanceRecord>{
 const snapshot=parseSnapshot(input);const current=await adapter.read();
 if((current.record?.version??null)!==expectedVersion)throw Error('VERSION_CONFLICT');
 const record:FinanceRecord={version:randomUUID(),snapshot,importedAt:new Date().toISOString(),importedBy:owner};
 await adapter.put(FINANCE_PREFIX+'history/'+record.version+'.json',record,{create:true});
 await adapter.put(FINANCE_CURRENT,record,current.etag?{etag:current.etag}:{create:true});
 return record;
}

import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {ECONVENI_WORKFLOW_TABLE,econveniDatabase,econveniStore} from './runtimeStore';
import {econveniCredentialStore} from './credentials';
import {EconveniHttpSession} from './httpSession';
import {withEconveniAccount} from './accountWorkflow';
import {EditOnlyWorkflow,editOnlyKey,editOnlyInventoryKey,type EditOnlyReceipt} from './editOnlyWorkflow';
import {editOnlyProductId} from './editOnlyModel';

/** Reuses the established account lease, credential secret, send interval and durable table. */
export async function withEditOnlyWorkflow<T>(productId:string,actor:string,operation:(workflow:EditOnlyWorkflow)=>Promise<T>):Promise<T>{
 editOnlyProductId(productId);const lock=econveniStore(editOnlyInventoryKey(productId)),session=new EconveniHttpSession(fetch,{editOnly:true});
 const store={
  async read():Promise<EditOnlyReceipt|null>{const r=await econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:editOnlyKey(productId)},ConsistentRead:true}));return r.Item as EditOnlyReceipt??null;},
  commit:(previous:EditOnlyReceipt|null,next:EditOnlyReceipt,reserveSend=false)=>lock.commitNative(previous,next,[],reserveSend),
 };
 return withEconveniAccount(lock,session,()=>econveniCredentialStore.credentials(),()=>operation(new EditOnlyWorkflow(store,session,actor)));
}

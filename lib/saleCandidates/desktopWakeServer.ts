import 'server-only';
import {econveniDatabase,ECONVENI_WORKFLOW_TABLE} from '../listing/econveni/runtimeStore';
import {createDesktopWakeStore} from './desktopWakeStore';
import {createDesktopWakePublisher} from './desktopWakePublisher';
/** Only saleAutomation is configured as publisher. A delivery failure must not
 * corrupt the receipt or turn an existing business workflow into a new command. */
export async function publishDesktopReceiptWake(id:string){
 const endpoint=process.env.DESKTOP_WAKE_GRAPHQL_URL;if(!endpoint)return true;
 try{await createDesktopWakeStore(econveniDatabase,ECONVENI_WORKFLOW_TABLE).publish(id,createDesktopWakePublisher(endpoint,process.env.AWS_REGION||'us-west-2'));return true;}
 catch{console.warn('DESKTOP_WAKE_PENDING');return false;} // Retained outbox; no sensitive payload/logs.
}

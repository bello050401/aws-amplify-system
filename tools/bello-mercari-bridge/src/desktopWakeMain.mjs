import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,GetCommand} from '@aws-sdk/lib-dynamodb';
import {fromIni} from '@aws-sdk/credential-provider-ini';
import {createDesktopWakeStore} from '../../../lib/saleCandidates/desktopWakeStore.ts';
import {openDesktopDelivery} from './desktopWakeDelivery.mjs';
import {createDesktopWakeReceiver,connectDesktopWake} from './desktopWakeReceiver.mjs';
import {createIamDesktopTransport} from './desktopWakeTransport.mjs';
import {desktopWakeWorker} from './desktopWakeWorker.mjs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

/** Explicit local opt-in only. This does not install/start a service or change
 * the user-stopped bello-pc heartbeat. Existing local AWS profile, no secrets. */
export async function runDesktopWakeListener(config){
 for(const field of ['endpoint','region','profile','candidateTable','deliveryDirectory','origin','cwd','enabledAt'])if(typeof config[field]!=='string'||!config[field])throw Error('DESKTOP_WAKE_CONFIGURATION_REQUIRED');
 if(!Number.isFinite(Date.parse(config.enabledAt))||Date.parse(config.enabledAt)>Date.now())throw Error('DESKTOP_WAKE_ACTIVATION_INVALID');
 if(config.enabled!==true)throw Error('DESKTOP_WAKE_NOT_ENABLED');
 const credentials=fromIni({profile:config.profile});
 const client=new DynamoDBClient({region:config.region,credentials,maxAttempts:2});
 const db=DynamoDBDocumentClient.from(client);
 let stopped=false,connection;
 const dispatch=desktopWakeWorker({...config,shouldStop:()=>stopped});
 const transport=createIamDesktopTransport({...config,credentials});
 const delivery=openDesktopDelivery(config.deliveryDirectory);
 const readExact=async event=>{
  const [j,c]=await Promise.all([
   db.send(new GetCommand({TableName:'BelloEconveniWorkflow',Key:{pk:'SALE_DESKTOP#'+event.jobId},ConsistentRead:true})),
   db.send(new GetCommand({TableName:config.candidateTable,Key:{id:event.candidateId},ConsistentRead:true})),
  ]);return {job:j.Item,candidate:c.Item};
 };
 const receiver=createDesktopWakeReceiver({readExact,delivery,dispatch,enabledAt:config.enabledAt,observeOnly:config.observeOnly===true,onResult:result=>console.log(JSON.stringify({type:'DESKTOP_WAKE_RESULT',...result})),onError:()=>console.error('DESKTOP_WAKE_REJECTED')});
 const outbox=createDesktopWakeStore(db,'BelloEconveniWorkflow');
 const stop=()=>{stopped=true;connection?.close();void receiver.close();};
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{
  // At most three connection attempts per invocation. Waits are network retry
  // backoff only, never receipt scans, model polling or a heartbeat.
  for(let attempt=0;attempt<3&&!stopped;attempt++){
   try{connection=await connectDesktopWake({transport,outbox,receiver,onError:()=>console.error('DESKTOP_WAKE_REJECTED')});if(stopped){await connection.close();break;}console.log(JSON.stringify({type:'DESKTOP_WAKE_CONNECTED',observeOnly:config.observeOnly===true}));await connection.closed;}
   catch{console.error('DESKTOP_WAKE_CONNECTION_UNAVAILABLE');}
   if(!stopped&&attempt<2)await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
  }
 }finally{
  await connection?.close();await receiver.close();delivery.close();client.destroy();process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
 }
 if(!stopped)throw Error('DESKTOP_WAKE_RECONNECT_LIMIT');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const {readFile}=await import('node:fs/promises');
 // Path only, never credentials on the command line. No defaults enable it.
 const config=JSON.parse(await readFile(process.argv[2],'utf8'));
 await runDesktopWakeListener(config);
}

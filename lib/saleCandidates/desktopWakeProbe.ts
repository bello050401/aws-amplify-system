import {createHash} from 'node:crypto';
import type {DesktopWake} from './desktopWake';

/** Private IAM deployment probe. The fixed nonexistent IDs cannot identify a
 * real receipt and never create a job, claim, sale, inventory or EC command. */
export async function probeDesktopWake(publish:(event:DesktopWake)=>Promise<void>,now=Date.now()){
 if(!Number.isSafeInteger(now)||now<0)throw Error('DESKTOP_WAKE_PROBE_TIME_INVALID');
 const empty='0'.repeat(64);
 const event:DesktopWake={jobId:empty,candidateId:empty,snapshot:empty,windowStart:now,windowEnd:now+60000,wakeKey:createHash('sha256').update('BELLO_DESKTOP_TRANSPORT_PROBE_V1:'+now).digest('hex')};
 await publish(event);
 return {mode:'DESKTOP_WAKE_PROBE',published:true,event};
}

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

/** SQLite's exclusive owner transaction is an OS lock: a crashed process cannot
 * strand future receipts. Its interrupted GUI deliveries remain quarantined. */
export function openDesktopDelivery(directory,ownerDirectory=path.join(process.env.LOCALAPPDATA||os.tmpdir(),'BELLO','MercariDesktopWakeOwner')){
 fs.mkdirSync(directory,{recursive:true});
 fs.mkdirSync(ownerDirectory,{recursive:true});
 // The default owner path is fixed for this OS user, independent of profile,
 // checkout, endpoint, or delivery DB path: there is only one native desktop.
 const lock=path.join(ownerDirectory,'desktop-wake.owner'),token=randomUUID();
 const owner=new DatabaseSync(path.join(ownerDirectory,'desktop-wake-owner.sqlite'));
 try{owner.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS held(token TEXT);');}
 catch{owner.close();throw Error('DESKTOP_OWNER_BUSY');}
 // Preserve compatibility with an older listener holding only the marker.
 // Never replace a live or unrecognizable owner, even after taking our OS lock.
 if(fs.existsSync(lock)){
  try{
   const previous=JSON.parse(fs.readFileSync(lock,'utf8'));
   if(!Number.isSafeInteger(previous.pid)||previous.pid<1)throw Error('DESKTOP_OWNER_UNKNOWN');
   let dead=false;try{process.kill(previous.pid,0);}catch(e){if(e.code==='ESRCH')dead=true;else throw e;}
   if(!dead)throw Error('DESKTOP_OWNER_BUSY');
   fs.copyFileSync(lock,lock+'.recovered-'+token,fs.constants.COPYFILE_EXCL);
  }catch(e){owner.close();throw e;}
 }
 let fd;
 try{fd=fs.openSync(lock,'w');fs.writeFileSync(fd,JSON.stringify({pid:process.pid,token}));fs.fsyncSync(fd);}
 catch(error){if(fd!==undefined)fs.closeSync(fd);owner.close();throw error;}
 let db;
 try{
  db=new DatabaseSync(path.join(directory,'desktop-wake.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS deliveries(wakeKey TEXT PRIMARY KEY,jobId TEXT NOT NULL,snapshot TEXT NOT NULL,status TEXT NOT NULL,detail TEXT NOT NULL);');
  db.exec("UPDATE deliveries SET status='QUARANTINED' WHERE status='DISPATCHING'");
 }catch(error){fs.closeSync(fd);fs.unlinkSync(lock);owner.close();throw error;}
 const get=(event,mode)=>db.prepare("SELECT * FROM deliveries WHERE wakeKey=? OR (jobId=? AND snapshot=? AND status<>'DEFERRED' AND NOT (?='RECONCILE_ONLY' AND coalesce(json_extract(detail,'$.mode'),'UNKNOWN')='NORMAL_UI')) ORDER BY rowid DESC LIMIT 1").get(event.wakeKey,event.jobId,event.snapshot,mode??'NORMAL_UI');
 return {get,
  start(event,detail){
   db.exec('BEGIN IMMEDIATE');
   try{if(get(event,detail.mode))throw Error('DESKTOP_DELIVERY_EXISTS');db.prepare("INSERT INTO deliveries VALUES(?,?,?,'DISPATCHING',?)").run(event.wakeKey,event.jobId,event.snapshot,JSON.stringify(detail));db.exec('COMMIT');}
   catch(error){db.exec('ROLLBACK');throw error;}
  },
  finish(event,status){
   if(!['COMPLETE','QUARANTINED','DEFERRED'].includes(status))throw Error('DESKTOP_DELIVERY_STATUS_INVALID');
   const r=db.prepare("UPDATE deliveries SET status=? WHERE wakeKey=? AND status='DISPATCHING'").run(status,event.wakeKey);
   if(r.changes!==1)throw Error('DESKTOP_DELIVERY_CHANGED');
  },
  close(){try{db.close();fs.closeSync(fd);const marker=JSON.parse(fs.readFileSync(lock,'utf8'));if(marker.token!==token)throw Error('DESKTOP_OWNER_CHANGED');fs.unlinkSync(lock);}finally{owner.close();}},
 };
}

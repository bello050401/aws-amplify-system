import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'bello-wake-launcher-'));
 t.after(()=>{const resolved=path.resolve(directory);assert(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bello-wake-launcher-'));fs.rmSync(resolved,{recursive:true,force:true});});
 const launcher=path.join(directory,'start.cjs'),listener=path.join(directory,'listener.mjs'),marker=path.join(directory,'marker.json');
 fs.copyFileSync(path.join(process.cwd(),'tools/bello-mercari-bridge/windows/Start-DesktopWakeListener.cjs'),launcher);
 fs.writeFileSync(listener,"import fs from 'node:fs';fs.writeFileSync("+JSON.stringify(marker)+",JSON.stringify({ipc:process.env.CODEX_TEST_IPC??null,key:process.env.OPENAI_API_KEY??null}));");
 const manifest={schemaVersion:1,nodePath:process.execPath,nodeSha256:sha(process.execPath),cliPath:process.execPath,cliSha256:sha(process.execPath),files:{'listener.mjs':sha(listener),'start.cjs':sha(launcher)}};
 fs.writeFileSync(path.join(directory,'manifest.json'),JSON.stringify(manifest));
 const config=path.join(directory,'config.json');fs.writeFileSync(config,JSON.stringify({cliSha256:manifest.cliSha256}));
 return {directory,launcher,listener,marker,run:()=>spawnSync(process.execPath,[launcher,config],{cwd:directory,env:{...process.env,CODEX_TEST_IPC:'fixture-private-ipc',OPENAI_API_KEY:'fixture-private-key'},encoding:'utf8',windowsHide:true,timeout:10000})};
}

test('frozen Node launcher starts only the pinned program and strips IPC/billing secrets',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);
 assert.deepEqual(JSON.parse(fs.readFileSync(f.marker,'utf8')),{ipc:null,key:null});
});

test('changed listener bytes fail before executing the program',t=>{
 const f=fixture(t);fs.appendFileSync(f.listener,'\n// changed after review\n');
 const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/DESKTOP_PACKAGE_CHANGED/);assert.equal(fs.existsSync(f.marker),false);
});

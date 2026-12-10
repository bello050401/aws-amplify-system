import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {runProcess,localEnvironment,writeEvidence} from '../src/pipeline/process.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(path.join(root,'package.json'));
const {buildSync}=require('esbuild');
const output=path.join(root,'tools/bello-dev-orchestrator/.tmp-mercari-event-path');fs.mkdirSync(output,{recursive:true});
const sources=['tools/bello-mercari-bridge/test/desktopWake.fixture.mjs','tools/bello-mercari-bridge/test/desktopWakeLauncher.fixture.mjs',...fs.readdirSync(path.join(root,'lib/saleCandidates')).filter(n=>/^desktop.*\.test\.(ts|mjs)$/.test(n)).map(n=>'lib/saleCandidates/'+n)];
const files=sources.map((source,index)=>{
 const outfile=path.join(output,`${index}-${path.basename(source).replace(/\.(ts|mjs)$/,'.mjs')}`);
 buildSync({entryPoints:[path.join(root,source)],bundle:true,platform:'node',format:'esm',packages:'external',outfile,logLevel:'silent'});return outfile;
});
// Compile, do not execute the actual listener (no AWS, browser or CLI worker).
buildSync({entryPoints:[path.join(root,'tools/bello-mercari-bridge/src/desktopWakeMain.mjs')],bundle:true,platform:'node',format:'esm',packages:'external',outfile:path.join(output,'listener-check.mjs'),logLevel:'silent'});
const result=await runProcess({file:'node',args:['--test','--test-concurrency=1',...files],cwd:root,env:localEnvironment(),timeoutMs:180000,maxBytes:1024*1024});
writeEvidence(output,'verification.json',{sources,worker:'host deterministic fixture checks; no model/browser calls',...result});
process.stdout.write(result.stdout);process.stderr.write(result.stderr);process.exitCode=result.ok?0:1;

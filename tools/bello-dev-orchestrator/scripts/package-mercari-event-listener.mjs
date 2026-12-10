import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(path.join(root,'package.json'));
const target=path.resolve(process.argv[2]??path.join(root,'artifacts/desktop-event-package'));
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.mkdirSync(target,{recursive:true});
require('esbuild').buildSync({entryPoints:[path.join(root,'tools/bello-mercari-bridge/src/desktopWakeMain.mjs')],outfile:path.join(target,'listener.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',banner:{js:"import {createRequire as __belloCreateRequire} from 'node:module'; const require=__belloCreateRequire(import.meta.url);"},logLevel:'silent'});
fs.copyFileSync(path.join(root,'tools/bello-mercari-bridge/windows/Start-DesktopWakeListener.ps1'),path.join(target,'start.ps1'));
const cli='C:/Users/win/.codex/packages/app-server-daemon/current/bin/codex.exe';
const revision=spawnSync('git',['rev-parse','HEAD'],{cwd:root,shell:false,windowsHide:true,encoding:'utf8'}).stdout?.trim();
const manifest={schemaVersion:1,builtAt:new Date().toISOString(),sourceRevision:revision,nodePath:process.execPath,nodeSha256:sha(process.execPath),cliPath:cli,cliSha256:sha(cli),model:'gpt-6.1-terra',effort:'low',files:{'listener.mjs':sha(path.join(target,'listener.mjs')),'start.ps1':sha(path.join(target,'start.ps1'))}};
fs.writeFileSync(path.join(target,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({packageDirectory:target,bundleSha256:manifest.files['listener.mjs'],model:manifest.model,effort:manifest.effort}));

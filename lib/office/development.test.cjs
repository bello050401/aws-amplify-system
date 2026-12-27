const {test}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('esbuild');
const vm=require('node:vm');
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const source=require('../listing/commonCategories.json');
const file='lib/listing/commonCategories.json';
const request=(patch={})=>JSON.stringify({file,categoryId:'dining-chair',from:'ダイニングチェア',to:'ダイニング用チェア',...patch});
async function harness(failRead=false){
 const built=await build({entryPoints:['lib/office/development.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['server-only']});
 const dirs=[];const module={exports:{}};
 vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>{
  if(id==='server-only')return {};
  if(id==='node:fs/promises')return {...fs,mkdtemp:async prefix=>{const d=await fs.mkdtemp(prefix);dirs.push(d);return d;},readFile:async(...args)=>{if(failRead)throw Error('INJECTED_READ_FAILURE');return fs.readFile(...args);}};
  if(['node:os','node:path','node:crypto'].includes(id))return require(id);
  throw Error('Unapproved module '+id);
 }});
 return {run:module.exports.development,dirs};
}
async function removed(dirs){for(const d of dirs)await assert.rejects(()=>fs.stat(d),{code:'ENOENT'});}
test('actual bundled source is edited, validated and returned as a one-line unified diff',async()=>{
 const h=await harness(),before=await fs.readFile(file,'utf8');
 assert.equal(before.replace(/\r\n/g,'\n'),JSON.stringify(source,null,2)+'\n','Canonical bundle content must match the actual source file');
 const result=await h.run(request()),facts=JSON.parse(result.facts);
 assert.equal(facts.status,'succeeded');assert.equal(facts.source,file);assert.equal(facts.checks.length,6);
 assert.equal(facts.baselineSha256,crypto.createHash('sha256').update(JSON.stringify(source,null,2)+'\n').digest('hex'));
 assert(result.artifact.includes('--- a/'+file+'\n+++ b/'+file));assert(result.artifact.includes('-    "label": "ダイニングチェア",'));assert(result.artifact.includes('+    "label": "ダイニング用チェア",'));
 assert.equal(await fs.readFile(file,'utf8'),before,'The real repository must remain unchanged');assert.equal(h.dirs.length,1);await removed(h.dirs);
});
test('unsupported natural language and unknown keys fail with executable example instead of claiming success',async()=>{
 const h=await harness();for(const text of ['本番を修正して','ls; curl secret',JSON.stringify({file,categoryId:'dining-chair',from:'ダイニングチェア',to:'椅子',shell:'npm test'}),'[]'])await assert.rejects(()=>h.run(text),/OFFICE_DEVELOPMENT_UNSUPPORTED.*categoryId/);
 assert.equal(h.dirs.length,0);
});
test('path traversal, executable strings and customer data cannot become patches',async()=>{
 const h=await harness();for(const p of [{file:'../../AGENTS.md'},{categoryId:'../source'},{to:'<script>alert(1)</script>'},{to:'山田様専用'},{to:'abc\ncommand'},{to:'私の電話 090-1234-5678'}]){
  await assert.rejects(()=>h.run(request(p)),/UNSUPPORTED/);
 }
 assert.equal(h.dirs.length,0);
});
test('stale source, missing target, duplicate label and no-op are distinct failures',async()=>{
 const h=await harness();for(const [p,code] of [[{from:'古い表示'},'SOURCE_MISMATCH'],[{categoryId:'missing-category'},'TARGET_NOT_FOUND'],[{to:'ダイニングチェア'},'NO_CHANGE'],[{to:source.find(r=>r.id!=='dining-chair').label},'DUPLICATE_LABEL']])await assert.rejects(()=>h.run(request(p)),new RegExp(code));assert.equal(h.dirs.length,0);
});
test('concurrent tasks use independent temporary directories and clean up failures',async()=>{
 const h=await harness();await Promise.all([h.run(request()),h.run(request({to:'食卓用チェア'}))]);assert.equal(new Set(h.dirs).size,2);await removed(h.dirs);
 const failed=await harness(true);await assert.rejects(()=>failed.run(request()),/INJECTED_READ_FAILURE/);assert.equal(failed.dirs.length,1);await removed(failed.dirs);
});

test('natural language interior requests produce previews only',async()=>{
 const h=await harness();
 for(const [request,theme] of [['動物の森っぽくしろといったが、全然似てないのでもう少し寄せて','forest'],['AIオフィスの背景を夕方に','dusk'],['AIオフィスを緑の雰囲気に','mint']]){
 const r=await h.run(request);assert.equal(JSON.parse(r.facts).theme,theme);assert.match(r.artifact,/公開は行っていません/);
 }
 await assert.rejects(h.run('AIオフィスの背景を削除して'),/UNSUPPORTED/);assert.equal(h.dirs.length,0);
});

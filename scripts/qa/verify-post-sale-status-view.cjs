const {build}=require('esbuild'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{const b=await build({entryPoints:['lib/saleCandidates/postSaleStatusView.ts'],bundle:true,platform:'node',format:'cjs',write:false});const m={exports:{}};vm.runInNewContext(b.outputFiles[0].text,{module:m,exports:m.exports,Date});const f=m.exports.reconcilePostSaleStatusView;
const auto={c:{state:'SALE_AUTO_COMPLETE',completedAt:'2026-11-29T09:38:29Z'}},newer={candidateId:'c',state:'REVIEW',updatedAt:'2026-11-29T09:39:15Z'};
assert.equal(f({},[newer],auto).c.state,'SALE_EC_ATTENTION');assert.equal(Object.keys(f({},[{...newer,updatedAt:'2026-11-29T09:30:00Z'}],auto)).length,0);
assert.equal(Object.keys(f({},[{...newer,state:'COMPLETE'}],auto)).length,0);assert.equal(Object.keys(f({},[{...newer,updatedAt:'invalid'}],auto)).length,0);
const active={c:{state:'SALE_EC_ACTIVE',updatedAt:'2026-11-29T09:40:00Z'}};assert.equal(f(active,[newer],auto).c.state,'SALE_EC_ACTIVE');
assert.equal(f({c:{state:'SALE_EC_COMPLETE',updatedAt:'2026-11-29T09:38:00Z'}},[newer],{}).c.state,'SALE_EC_ATTENTION');assert.equal(auto.c.state,'SALE_AUTO_COMPLETE');
console.log('post-sale status view: 7 checks passed');})().catch(e=>{console.error(e);process.exitCode=1});

const {build}=require('esbuild'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 const built=await build({entryPoints:['lib/saleCandidates/automaticYahooStopCore.ts'],bundle:true,platform:'node',format:'cjs',write:false});
 const mod={exports:{}};vm.runInNewContext(built.outputFiles[0].text,{module:mod,exports:mod.exports,require,Date});
 const binding={candidateId:'a'.repeat(64),inventoryId:'inventory',inventoryVersion:'v1',externalId:'x1255302150',productId:'10193666',bindingVersion:'v1',bindingKind:'ECONVENI_ONLY',reconcileOnly:true};
 for(const [status,owned,expected] of [['closed',true,'DONE'],['open',true,'VERIFY_REQUIRED'],['closed',false,'REVIEW']]){
  let sends=0,commits=0;const evidence={auctionId:binding.externalId,owned,title:'chair',priceYen:1000,quantity:1,bids:0,bidders:0,highestBidders:0,status,checkedAt:new Date().toISOString()};
  const result=await mod.exports.runAutomaticYahooStop(binding,{read:async()=>null,check:async()=>{},observe:async()=>({ok:true,value:evidence}),cancel:async()=>{sends++;throw Error('unexpected cancellation');},commit:async(_old,next,reserve)=>{assert.equal(reserve,false);commits++;return next;}});
  assert.equal(result.status,expected);assert.equal(sends,0);assert.equal(commits,expected==='DONE'?1:0);
 }
 console.log('PASS: no-receipt reconciliation confirms owned closed listing; open or unowned never sends');
})().catch(e=>{console.error(e);process.exitCode=1;});

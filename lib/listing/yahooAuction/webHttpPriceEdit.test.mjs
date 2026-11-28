import test from 'node:test';import assert from 'node:assert/strict';
import {YahooWebSession} from './webHttpSession.ts';
const id='l1253936497';
function fixture(mode='success'){
 let price=10000,description='original',editReads=0,sends=0,reservations=0;
 const item=()=>`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{initialState:{item:{detail:{item:{auctionId:id,title:'Chair',price,quantity:1,status:'open',bids:0,biddersNum:0,highestBidders:{totalHighestBidders:0},amISellerInfo:{}}}}}}}})}</script>`;
 const inputs=(fields,type='')=>Object.entries(fields).map(([name,value])=>`<input ${type} name="${name}" value="${value}">`).join('');
 const edit=()=>{editReads++;if(mode==='before-drift'&&editReads>=3)description='changed';return `<form name="auction" method="post" action="/sell/jp/show/preview">${inputs({aID:id,mode:'update','.crumb':'fresh',md5:'fresh',Title:'Chair',salesmode:'buynow',BidOrBuyPrice:price})}<textarea name="Description">${description}</textarea></form>`;};
 const preview=()=>`<form name="auction" method="post">${inputs({aID:id,mode:'update','.crumb':'fresh',md5:'fresh',Title:'Chair',salesmode:'buynow',comefrprv:'1',BidOrBuyPrice:8000,StartPrice:8000},'type="hidden"')}</form><button id="btnEditConfirm_down" onclick="auc_submitpreview_disabled();previewPcSubmit(document.auction, 'https://auctions.yahoo.co.jp/sell/jp/config/submit', '', '', 'UTF-8');"></button>`;
 const opened=YahooWebSession.fromStoredSession(JSON.stringify({schemaVersion:1,origin:'https://auctions.yahoo.co.jp',cookieHeader:'session=fixture',capturedAt:'2026-11-01T00:00:00Z',verifiedAt:'2026-11-01T00:00:00Z'}),{fetchImpl:async(url,options)=>{
  const path=new URL(url).pathname;let html;
  if(path==='/jp/auction/'+id)html=item();else if(path==='/sell/jp/show/updateauction')html=edit();else if(path==='/sell/jp/show/preview')html=preview();else if(path==='/sell/jp/config/submit'){assert.equal(reservations,1);assert.equal(options.method,'POST');sends++;price=8000;if(mode==='after-drift')description='changed';if(mode==='lost')throw Error('response lost');html='';}else assert.fail(path);
  return new Response(html,{headers:{'content-type':'text/html'}});
 }});
 return {session:opened.value,sends:()=>sends,reserve:async()=>{reservations++;}};
}
async function approve(f){const before=await f.session.inspectPriceOnlyState(id);assert.equal(before.ok,true);return {auctionId:id,title:'Chair',oldPrice:10000,newPrice:8000,sourceFingerprint:before.value.sourceFingerprint,termsAccepted:true};}
test('same-ID price update reserves once and reconciles a lost response with full nonprice fingerprint',async()=>{for(const mode of ['success','lost']){const f=fixture(mode),approval=await approve(f);const result=await f.session.updatePriceOnly(approval,f.reserve);assert.equal(result.ok,true);assert.equal(f.sends(),1);assert.equal((await f.session.updatePriceOnly(approval,f.reserve)).code,'PRICE_UPDATE_ALREADY_ATTEMPTED');assert.equal(f.sends(),1);}});
test('unchanged title and quantity do not hide description drift immediately before or after final send',async()=>{const before=fixture('before-drift');assert.equal((await before.session.updatePriceOnly(await approve(before),before.reserve)).ok,false);assert.equal(before.sends(),0);const after=fixture('after-drift');assert.equal((await after.session.updatePriceOnly(await approve(after),after.reserve)).code,'PRICE_UPDATE_RESULT_UNKNOWN');assert.equal(after.sends(),1);});

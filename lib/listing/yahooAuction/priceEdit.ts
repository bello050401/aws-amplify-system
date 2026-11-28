import {parse,type DefaultTreeAdapterMap} from 'parse5';
import {createHash} from 'node:crypto';
type Node=DefaultTreeAdapterMap['node'];type El=DefaultTreeAdapterMap['element'];
const origin='https://auctions.yahoo.co.jp';
const attr=(n:El,k:string)=>n.attrs.find(a=>a.name===k)?.value;
const text=(n:Node):string=>'value'in n?n.value:'childNodes'in n?n.childNodes.map(text).join(''):'';
function nodes(root:Node):El[]{const pending=[root],out:El[]=[];while(pending.length){const n=pending.shift()!;if(out.length>30000)throw Error('DOCUMENT_LIMIT');if('tagName'in n)out.push(n);if('childNodes'in n)pending.push(...n.childNodes);}return out;}
/** Copy the current edit form's successful controls, changing only its price. */
export function priceEditPreviewRequest(html:string,id:string,oldPrice:number,nextPrice:number){
 if(Buffer.byteLength(html)>2*1024*1024||!Number.isSafeInteger(oldPrice)||!Number.isSafeInteger(nextPrice)||nextPrice<1||nextPrice>oldPrice)throw Error('INVALID_PRICE');
 const forms=nodes(parse(html)).filter(n=>n.tagName==='form'&&attr(n,'name')==='auction'&&attr(n,'method')?.toLowerCase()==='post');
 if(forms.length!==1||new URL(attr(forms[0],'action')??'',origin).href!==origin+'/sell/jp/show/preview')throw Error('FORM_CHANGED');
 const body=new URLSearchParams();
 for(const n of nodes(forms[0])){
  const name=attr(n,'name');if(!name||attr(n,'disabled')!==undefined)continue;
  let parent:Node|null=n.parentNode;let disabled=false;while(parent&&parent!==forms[0]){if('tagName'in parent&&parent.tagName==='fieldset'&&attr(parent,'disabled')!==undefined)disabled=true;parent='parentNode'in parent?parent.parentNode:null;}if(disabled)continue;
  if(n.tagName==='input'){
   const type=(attr(n,'type')??'text').toLowerCase();if(['button','reset','submit','file','image'].includes(type)||['radio','checkbox'].includes(type)&&attr(n,'checked')===undefined)continue;
   body.append(name,attr(n,'value')??(['checkbox','radio'].includes(type)?'on':''));
  }else if(n.tagName==='textarea')body.append(name,text(n));
  else if(n.tagName==='select'){const options=nodes(n).filter(c=>c.tagName==='option'&&attr(c,'disabled')===undefined);const selected=options.filter(c=>attr(c,'selected')!==undefined);for(const option of selected.length?selected:options.slice(0,1))body.append(name,attr(option,'value')??text(option));}
 }
 if(body.get('aID')!==id||!body.get('.crumb')||!body.get('md5')||body.getAll('BidOrBuyPrice').length!==1||Number(body.get('BidOrBuyPrice'))!==oldPrice)throw Error('FORM_CHANGED');
 if(body.get('mode')!=='update')throw Error('FORM_CHANGED');
 if(body.get('salesmode')!=='buynow')throw Error('UNSUPPORTED_AUCTION_TYPE');
 body.set('BidOrBuyPrice',String(nextPrice));
 return body;
}
export function priceEditFingerprint(body:URLSearchParams){
 const ignored=new Set(['BidOrBuyPrice','StartPrice','.crumb','md5']);
 return createHash('sha256').update(JSON.stringify([...body].filter(([k])=>!ignored.has(k)).sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv)))).digest('hex');
}
const finalNames=new Set(`comefrprv lastsubmit isFirstSubmit aID mode category md5 tos fnavi CloseEarly pagetype newsubmitform Title auction_server uploadserver ImageCntMax encode dskPayment shiptime submit_description BidOrBuyPrice salesmode shippinginput ypmOK browserAcceptLanguage ipCountryCode StartPrice specInfoSelectType categoryPath Duration badRatingRatio AutoExtension numResubmit initNumResubmit mgc shipping Description_disp .crumb is_paypay_fleamarket_cross_listing is_international_linkage_consent_displayed`.split(' '));
for(let i=1;i<=10;i++)for(const name of ['ImageFullPath','ImageWidth','ImageHeight'])finalNames.add(name+i);
for(let i=1;i<=10;i++)finalNames.add(`Image${i}Uploaded`);
/** The observed update confirmation preserves this auction ID; no relisting mode accepted. */
export function priceEditFinalRequest(html:string,id:string,newPrice:number,source:URLSearchParams){
 if(Buffer.byteLength(html)>2*1024*1024)throw Error('DOCUMENT_LIMIT');
 const all=nodes(parse(html)),forms=all.filter(n=>n.tagName==='form'&&attr(n,'name')==='auction'&&attr(n,'method')==='post');
 const button=all.filter(n=>attr(n,'id')==='btnEditConfirm_down');
 if(forms.length!==1||attr(forms[0],'action')||button.length!==1||attr(button[0],'disabled')!==undefined||attr(button[0],'onclick')!=="auc_submitpreview_disabled();previewPcSubmit(document.auction, 'https://auctions.yahoo.co.jp/sell/jp/config/submit', '', '', 'UTF-8');")throw Error('FINAL_ACTION_CHANGED');
 const body=new URLSearchParams();
 for(const n of nodes(forms[0])){if(!['input','select','textarea','button'].includes(n.tagName))continue;const name=attr(n,'name');if(!name||attr(n,'disabled')!==undefined)continue;
  if(n.tagName!=='input'||attr(n,'type')!=='hidden'||!finalNames.has(name)||body.has(name))throw Error('FINAL_FORM_CHANGED');
  body.set(name,attr(n,'value')??'');
 }
 if(body.get('aID')!==id||body.get('mode')!=='update'||body.get('salesmode')!=='buynow'||body.get('comefrprv')!=='1'||!body.get('.crumb')||!body.get('md5')||Number(body.get('BidOrBuyPrice'))!==newPrice||Number(body.get('StartPrice'))!==newPrice)throw Error('FINAL_FORM_CHANGED');
 // Shipping is locked in the edit form and echoed by Yahoo only in the final
 // confirmation. Preserve that fresh server value; never manufacture it.
 for(const key of ['Title','category',...Array.from({length:10},(_,i)=>`ImageFullPath${i+1}`)])if(body.has(key)&&body.get(key)!==source.get(key))throw Error('NON_PRICE_CHANGED:'+key);
 return body;
}

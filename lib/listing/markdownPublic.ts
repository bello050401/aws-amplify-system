import {parse,type DefaultTreeAdapterTypes} from 'parse5';
import {mercariPublicListingUrl} from './markdown';
export type PublicMarkdownPrice={price:number|null;checkedAt:string;reason?:string;stopBatch?:boolean;retryAfterSeconds?:number};
const unknown=():PublicMarkdownPrice=>({price:null,checkedAt:new Date().toISOString(),reason:'公開ページの現在価格を確認できません。商品ページを確認してください。'});
/** Public HTML evidence is a trial input only, never an authenticated write observation. */
export function parsePublicMarkdownPrice(html:string,listingId:string):number|null{
 if(html.length>1000000||/captcha|access denied|robot verification|challenge-platform/i.test(html))return null;
 const root=parse(html),scripts:string[]=[];
 const visit=(node:DefaultTreeAdapterTypes.Node)=>{if('tagName' in node&&node.tagName==='script'&&node.attrs.some(a=>a.name==='type'&&a.value==='application/ld+json'))scripts.push(node.childNodes.map(n=>'value' in n?n.value:'').join(''));if('childNodes' in node)for(const child of node.childNodes)visit(child);};visit(root);
 const prices:number[]=[];let matches=0;
 const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
 const product=(value:unknown)=>{if(Array.isArray(value)){value.forEach(product);return;}if(!isRecord(value))return;
  if(Array.isArray(value['@graph']))value['@graph'].forEach(product);
  const types=Array.isArray(value['@type'])?value['@type']:[value['@type']];if(!types.includes('Product'))return;
  const identities=[value.url,value['@id']].filter(v=>v!==undefined);if(!identities.length||!identities.every(url=>typeof url==='string'&&mercariPublicListingUrl(listingId,url)))return;matches++;
  const offers=Array.isArray(value.offers)?value.offers:[value.offers];if(offers.length!==1)return;
  for(const offer of offers){if(!isRecord(offer)||offer['@type']!=='Offer'||offer.priceCurrency!=='JPY'||typeof offer.availability!=='string'||!['https://schema.org/InStock','http://schema.org/InStock'].includes(offer.availability))continue;
   if(offer.url!==undefined&&(typeof offer.url!=='string'||!mercariPublicListingUrl(listingId,offer.url)))return;
   const raw=offer.price;if(!(typeof raw==='number'||typeof raw==='string'&&/^[1-9]\d*$/.test(raw)))continue;const price=Number(raw);
   if(Number.isSafeInteger(price)&&price>=300&&price<=9999999)prices.push(price);
  }
 };
 for(const script of scripts)try{const value:unknown=JSON.parse(script);product(value);}catch{return null;}
 return matches===1&&prices.length===1?prices[0]:null;
}
export async function readPublicMarkdownPrice(listingId:string,url:string,transport:typeof fetch=fetch):Promise<PublicMarkdownPrice>{
 const safe=mercariPublicListingUrl(listingId,url);if(!safe)return unknown();
 try{const response=await transport(safe,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'text/html'}});
  if(response.status===429){const header=response.headers.get('retry-after'),seconds=header&&/^\d+$/.test(header)?Number(header):header?Math.ceil((Date.parse(header)-Date.now())/1000):NaN;return {...unknown(),stopBatch:true,...(Number.isFinite(seconds)&&seconds>=0?{retryAfterSeconds:seconds}:{}),reason:'公開ページの利用制限を確認しました。選択商品の確認を中止しました。時間をおいてから再確認してください。'};}
  if(!response.ok||response.status!==200||response.url&&response.url!==safe||!/^text\/html(?:;|$)/i.test(response.headers.get('content-type')??'')||Number(response.headers.get('content-length')??0)>1000000)return unknown();
  const reader=response.body?.getReader();if(!reader)return unknown();const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>1000000){await reader.cancel();return unknown();}chunks.push(next.value);}}finally{reader.releaseLock();}
  const html=new TextDecoder().decode(Buffer.concat(chunks)),price=parsePublicMarkdownPrice(html,listingId);
  return price===null?unknown():{price,checkedAt:new Date().toISOString()};
 }catch{return unknown();}
}

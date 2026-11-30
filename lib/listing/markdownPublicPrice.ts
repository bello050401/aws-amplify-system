import {parse} from 'parse5';
import {mercariPublicListingUrl} from './markdown';

export type PublicMarkdownPrice={price:number;url:string;checkedAt:string};
const failure='公開ページの価格を確認できませんでした。商品ページを開いて確認してください。';
/** Only a matching Product's single JPY Offer is evidence. Never use recommendations or page text. */
export function parsePublicMarkdownPrice(html:string,listingId:string):number{
 const url=mercariPublicListingUrl(listingId,'https://jp.mercari.com/shops/product/'+listingId);
 if(!url)throw Error(failure);
 const nodes:any[]=[parse(html)],products:any[]=[];
 while(nodes.length){const node=nodes.pop();
  if(node.tagName==='script'&&node.attrs?.some((a:any)=>a.name==='type'&&a.value.toLowerCase()==='application/ld+json')){
   try{const queue:any[]=[JSON.parse((node.childNodes??[]).map((n:any)=>n.value??'').join(''))];
    while(queue.length){const value=queue.pop();if(Array.isArray(value)){queue.push(...value);continue;}if(!value||typeof value!=='object')continue;
     if(value['@type']==='Product'||Array.isArray(value['@type'])&&value['@type'].includes('Product'))products.push(value);
     if(Array.isArray(value['@graph']))queue.push(...value['@graph']);
    }
   }catch{/* Invalid structured data is not price evidence. */}
  }
  nodes.push(...node.childNodes??[]);
 }
 const prices:number[]=[];
 for(const product of products){
  if(mercariPublicListingUrl(listingId,product.url??product['@id'])!==url)continue;
  const offers=Array.isArray(product.offers)?product.offers:[product.offers];
  if(offers.length!==1)throw Error(failure);
  const offer=offers[0];
  if(!offer||offer['@type']!=='Offer'||offer.priceCurrency!=='JPY'||offer.availability!=='https://schema.org/InStock')throw Error(failure);
  if(offer.url&&mercariPublicListingUrl(listingId,offer.url)!==url)throw Error(failure);
  if(typeof offer.price!=='number'&&!(typeof offer.price==='string'&&/^\d+$/.test(offer.price)))throw Error(failure);
  const price=Number(offer.price);
  if(!Number.isSafeInteger(price)||price<300||price>9999999)throw Error(failure);
  prices.push(price);
 }
 if(prices.length!==1)throw Error(failure);
 return prices[0];
}

/** One anonymous public HTML GET, no redirects, cookies, retries or alternate endpoints. */
export async function fetchPublicMarkdownPrice(listingId:string,link:string,read:typeof fetch=fetch):Promise<PublicMarkdownPrice>{
 const url=mercariPublicListingUrl(listingId,link);if(!url)throw Error(failure);
 const response=await read(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'text/html','User-Agent':'BELLO/1.0 (user-requested single-product price preview)'}});
 if(response.status===403||response.status===429){await response.body?.cancel();throw Error('公開ページの取得が制限されています。再取得を停止し、商品ページで確認してください。');}
 if(!response.ok||response.redirected||!response.headers.get('content-type')?.toLowerCase().startsWith('text/html')||!response.body){await response.body?.cancel();throw Error(failure);}
 const reader=response.body.getReader();let size=0;const parts:Uint8Array[]=[];
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>2_000_000){await reader.cancel();throw Error(failure);}parts.push(part.value);}}
 finally{reader.releaseLock();}
 const html=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts));
 return {price:parsePublicMarkdownPrice(html,listingId),url,checkedAt:new Date().toISOString()};
}

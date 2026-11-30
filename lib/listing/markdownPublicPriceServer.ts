import 'server-only';
import {markdownBindingContext} from './markdownQueue';
import {fetchPublicMarkdownPrice} from './markdownPublicPrice';

const nextRead=new Map<string,number>();
/** Read binding only. Public observations never enter the authoritative price cache or queue. */
export async function readPublicMarkdownPrice(actor:string,inventoryId:string){
 if(!actor||!/^[-a-zA-Z0-9]{8,80}$/.test(inventoryId))throw Error('対象の商品を確認してください。');
 const now=Date.now();for(const [key,until]of nextRead)if(until<=now)nextRead.delete(key);
 if(nextRead.size>=1000||nextRead.has(actor))throw Error('少し待ってから、選んだ商品を取得してください。');
 nextRead.set(actor,now+15000);
 try{
  const ctx=await markdownBindingContext();
  const matching=(ctx.bindings.get(inventoryId)??[]).filter(b=>b.channel==='MERCARI_SHOPS');
  if(matching.length!==1)throw Error('商品の連携先を確認できません。');
  const binding=matching[0],product=ctx.manual.snapshot?.products.find(p=>p.productId===binding.productId);
  const link=product?.channels.MERCARI_SHOPS.listingUrl;
  if(!link)throw Error('公開商品ページを確認できません。');
  return await fetchPublicMarkdownPrice(binding.listingId,link);
 }catch{
  nextRead.set(actor,now+60000);
  throw Error('公開価格を取得できませんでした。制限や商品情報を確認し、商品ページで価格を確認してください。');
 }
}

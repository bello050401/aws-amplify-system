import {markdownBindingContext,readMarkdownPriceCaches,readMarkdownBusyInventory} from '../../lib/listing/markdownQueue';
async function main(){
 const ctx=await markdownBindingContext();
 const ids=[...ctx.bindings.keys()];
 const [caches,busy]=await Promise.all([readMarkdownPriceCaches(ids),readMarkdownBusyInventory(ctx.bindings)]);
 console.log(JSON.stringify({snapshotVersion:ctx.manual.snapshot?.version,checkedAt:ctx.manual.snapshot?.checkedAt,linkedInventoryCount:ids.length,cacheCount:caches.size,busyCount:busy.size}));
}
main().catch(error=>{console.error(JSON.stringify({name:error?.name,message:error?.message}));process.exitCode=1;});

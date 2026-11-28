import {fromIni} from '@aws-sdk/credential-providers';
import {SecretsManagerClient} from '@aws-sdk/client-secrets-manager';
import {EconveniCredentialStore} from '../../lib/listing/econveni/credentials';
import {EconveniHttpSession,readForms} from '../../lib/listing/econveni/httpSession';
import {parse} from 'parse5';
async function main(){
 const store=new EconveniCredentialStore(new SecretsManagerClient({region:'us-west-2',credentials:fromIni({profile:'Bello'})}));
 const credentials=await store.credentials();if(!credentials)throw Error('NOT_CONFIGURED');
 const session=new EconveniHttpSession();
 try{
  await session.login(credentials);
  const catalog=await session.readExternalCatalog();
  const product=catalog.find(p=>p.channels.YAHOO.state==='ACTIVE');
  if(!product)throw Error('NO_ACTIVE_YAHOO');
  // Read one existing active product's form, never follow a command URL.
  const page=await session.productPage('https://smart.e-conveni.net/product.php?action=product_update&products_id='+product.productId);
  const forms=readForms(page),fields=forms.flatMap(f=>f.fields).filter(f=>/price|price|update|action|exhibit/i.test(f.name));
  const nodes:any[]=[parse(page.html)],links:{text:string;href:string}[]=[];
  const text=(n:any):string=>n.value??(n.childNodes??[]).map(text).join('');
  while(nodes.length){const n=nodes.pop();if(n.tagName==='a'){const href=n.attrs?.find((a:any)=>a.name==='href')?.value??'';if(/price|update|listing|exhibit|yen|change/i.test(href+text(n)))links.push({text:text(n).trim().slice(0,100),href});}nodes.push(...n.childNodes??[]);}
  console.log(JSON.stringify({productId:product.productId,catalogCount:catalog.length,channels:product.channels,fields:fields.map(f=>({name:f.name,value:f.value})),forms:forms.map(f=>({action:f.action,method:f.method})),links},null,2));
 }finally{session.dispose();}
}
main().catch(e=>{console.error(e?.code??e?.name??'READ_ONLY_AUDIT_FAILED');process.exitCode=1;});

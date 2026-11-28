import {NextResponse} from 'next/server';
import {requireCatalogAdmin,catalogFailure,partnerCatalogResponseHeaders} from '@/lib/inventory/partnerCatalog/server';
import {catalogJsonBody,requireCatalogMutationOrigin} from '@/lib/inventory/partnerCatalog/request';
import {loadWholesaleList,prepareWholesaleList} from '@/lib/inventory/wholesaleListServer';
import {wholesaleListSelection} from '@/lib/inventory/wholesaleList';
import {createWholesaleListPdf} from '@/lib/inventory/wholesaleListPdf';
export const dynamic='force-dynamic';export const runtime='nodejs';
const headers={...partnerCatalogResponseHeaders,Vary:'Cookie'};
export async function GET(){try{await requireCatalogAdmin();const items=await loadWholesaleList();await requireCatalogAdmin();return NextResponse.json({ok:true,items},{headers});}catch(e){const f=catalogFailure(e);return NextResponse.json({ok:false,error:f.error},{status:f.status,headers});}}
export async function POST(request:Request){try{await requireCatalogAdmin();requireCatalogMutationOrigin(request);let ids:string[];try{ids=wholesaleListSelection(await catalogJsonBody(request,20000));}catch{return NextResponse.json({ok:false,error:'1〜100件の商品を選択してください。'},{status:400,headers});}
 const selection=await prepareWholesaleList(ids);const bytes=await createWholesaleListPdf(selection.items,selection.photo);await requireCatalogAdmin();
 return new Response(Buffer.from(bytes),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="BELLO-wholesale.pdf"'}});
 }catch(e){const f=catalogFailure(e);return NextResponse.json({ok:false,error:f.error},{status:f.status,headers});}}

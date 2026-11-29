import {NextResponse} from 'next/server';
import {requireCatalogAdmin,partnerCatalogResponseHeaders} from '@/lib/inventory/partnerCatalog/server';
import {validInventoryId} from '@/lib/inventory/partnerCatalog/policy';
import {wholesaleListPhoto} from '@/lib/inventory/wholesaleListServer';
export const dynamic='force-dynamic';export const runtime='nodejs';
export async function GET(request:Request){const headers={...partnerCatalogResponseHeaders,Vary:'Cookie'};try{await requireCatalogAdmin();const id=new URL(request.url).searchParams.get('id');if(!validInventoryId(id))throw Error();const photo=await wholesaleListPhoto(id,new URL(request.url).searchParams.get("scope")==="catalog"?"catalog":undefined);await requireCatalogAdmin();return new Response(Buffer.from(photo.bytes),{headers:{...headers,'Content-Type':photo.contentType}});}catch{return NextResponse.json({ok:false,error:'写真を表示できません。'},{status:404,headers});}}

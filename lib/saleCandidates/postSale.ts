import {readSaleStock} from '@/lib/saleCandidates/saleStockServer';
import 'server-only';
import {getEcListingCatalogAction} from '@/app/actions/ecListingCatalog';
import {reviewEcListingAction,executeEcListingAction} from '@/app/actions/ecListingOperations';
import {reviewPostSaleCore,executePostSaleCore,recoverBaseStopCore,type PostSalePorts} from './postSaleCore';
import type {EcChannel} from '@/lib/listing/ecManagement';
import {inventoryDdb} from '@/lib/inventory/categoryPersistence';
import {candidateConfig} from './store';
import {releaseAutomationStock} from './automationStockLock';
import {postSaleMercariComplete} from './desktopJobs';
import {automaticYahooStop} from '@/lib/listing/econveni/automaticYahooStop';
export {PostSaleError} from './postSaleCore';
export type {PostSalePlan} from './postSaleModel';
const ports:PostSalePorts={readStock:readSaleStock,desktopMercariComplete:postSaleMercariComplete,releaseStock:(id,candidate)=>releaseAutomationStock(inventoryDdb,candidateConfig().tableName,id,candidate),catalog:getEcListingCatalogAction,reviewStop:(id,c)=>reviewEcListingAction(id,c,'STOP'),executeStop:r=>executeEcListingAction(r,true),automaticYahooStop:request=>automaticYahooStop({...request,reconcileOnly:true})};
export const reviewPostSale=(id:string,actor:string,packs:Partial<Record<EcChannel,number>>={})=>reviewPostSaleCore(ports,id,actor,packs);
export const executePostSale=(id:string,actor:string,token:string,confirmed:boolean,terms=false)=>executePostSaleCore(ports,id,actor,token,confirmed,terms);

export const recoverBaseStop=(id:string,actor:string,token:string,externalId:string)=>recoverBaseStopCore(ports,id,actor,token,externalId);

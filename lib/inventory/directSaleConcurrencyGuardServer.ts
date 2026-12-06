import 'server-only';
import outputs from '../../amplify_outputs.json';
import {inventoryDdb} from './categoryPersistence';
import {ECONVENI_WORKFLOW_TABLE} from '../listing/econveni/runtimeStore';
import {yahooRuntimeConfig} from '../listing/yahooAuction/webHttpRuntime';
import {createDirectSaleConcurrencyGuard} from './directSaleConcurrencyGuard';

/** Ordinary direct sales retain existing channel bindings and stop receipts. */
export const verifyDirectSaleConcurrency=(id:string)=>createDirectSaleConcurrencyGuard(inventoryDdb,ECONVENI_WORKFLOW_TABLE,yahooRuntimeConfig()?.stateTable??(outputs as unknown as {custom?:{yahooHttps?:{stateTable?:string}}}).custom?.yahooHttps?.stateTable)(id);

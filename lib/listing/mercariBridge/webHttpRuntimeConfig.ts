/** Browser/SSR deployment metadata stays outside the Lambda runtime module. */
import outputs from '../../../amplify_outputs.json';
export type MercariHttpsConfig={region:string;secretArn:string;slotTable:string;attemptTable:string;linkTable:string};
export function mercariHttpsRuntimeConfig():MercariHttpsConfig|null{
 return (outputs as unknown as {custom?:{mercariHttps?:MercariHttpsConfig}}).custom?.mercariHttps??null;
}

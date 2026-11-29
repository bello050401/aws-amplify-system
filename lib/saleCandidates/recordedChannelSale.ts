import {ScanCommand,type ScanCommandInput} from '@aws-sdk/lib-dynamodb';
import {CHANNELS,type SaleCandidate} from './model';
export const CHANNEL_RECORDED_SALE_REASON='CHANNEL_ORDER_ALREADY_RECORDED';
type Row=Record<string,unknown>;
type Reader={send:(command:ScanCommand)=>Promise<{Items?:Row[];LastEvaluatedKey?:Record<string,unknown>}>};
/** A Yahoo reservation deliberately has no sale date: exact order/channel still blocks replay.
 * Managed candidate DONE continuation bypasses this PENDING-only guard.
 * Exact order/channel only. Managed sibling lines are exempt only with durable DONE/soldId proof. */
export function createRecordedChannelSaleGuard(db:Reader,table:string,candidatesTable?:string){
 const scan=async(input:ScanCommandInput)=>{
  const rows:Row[]=[];let key:ScanCommandInput['ExclusiveStartKey'];
  for(let page=0;page<30;page++){
   const result=await db.send(new ScanCommand({...input,ConsistentRead:true,Limit:1000,ExclusiveStartKey:key}));rows.push(...result.Items??[]);
   key=result.LastEvaluatedKey;if(!key)return rows;
  }
  throw Error('CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE');
 };
 const read=async(c:SaleCandidate)=>{
  const rows=(await scan({TableName:table,ProjectionExpression:'id,market,externalProductId,saleEndDate,customFields',FilterExpression:c.channel==='YAHOO'?'(market=:market AND externalProductId=:order) OR contains(customFields,:order) OR #cf.#payment.#auction=:order':'market=:market AND externalProductId=:order',...(c.channel==='YAHOO'?{ExpressionAttributeNames:{'#cf':'customFields','#payment':'__belloYahooPayment','#auction':'auctionId'}}:{}),ExpressionAttributeValues:{':market':CHANNELS[c.channel].market,':order':c.orderId}})).filter(row=>{
   if(c.channel==='YAHOO'){
    let custom=row.customFields;
    if(typeof custom==='string'){const raw=custom;try{custom=JSON.parse(raw);}catch{if(raw.includes(c.orderId))throw Error('CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE');}}
    if(custom&&typeof custom==='object'&&(custom as {__belloYahooPayment?:{auctionId?:unknown}}).__belloYahooPayment?.auctionId===c.orderId)return true;
   }
   return typeof row.id==='string'&&row.market===CHANNELS[c.channel].market&&row.externalProductId===c.orderId&&(c.channel==='YAHOO'||typeof row.saleEndDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.saleEndDate)&&Number.isFinite(Date.parse(row.saleEndDate))&&new Date(row.saleEndDate).toISOString().slice(0,10)===row.saleEndDate);
  });
  if(!rows.length)return false;
  if(c.channel!=='BASE'||!c.orderLineId||!candidatesTable)return true;
  const siblings=await scan({TableName:candidatesTable,ProjectionExpression:'id,channel,orderId,orderLineId,#s,#r',FilterExpression:'channel=:channel AND orderId=:order AND #s=:done',ExpressionAttributeNames:{'#s':'state','#r':'result'},ExpressionAttributeValues:{':channel':c.channel,':order':c.orderId,':done':'DONE'}});
  return rows.some(row=>!siblings.some(s=>s.state==='DONE'&&s.channel===c.channel&&s.orderId===c.orderId&&s.id!==c.id&&typeof s.orderLineId==='string'&&s.orderLineId.length>0&&s.orderLineId!==c.orderLineId&&(s.result as {soldId?:string}|undefined)?.soldId===row.id));
 };
 const initial=new Map<string,Promise<boolean>>();
 return async(c:Pick<SaleCandidate,'channel'|'orderId'|'state'> & Partial<SaleCandidate>,beforeMutation=false)=>{
  if(!['BASE','YAHOO'].includes(c.channel)||c.state!=='PENDING'||!c.orderId)return false;
  const key=JSON.stringify([c.id,c.channel,c.orderId,c.orderLineId]);
  try{if(beforeMutation)return await read(c as SaleCandidate);let value=initial.get(key);if(!value){value=read(c as SaleCandidate);initial.set(key,value);}return await value;}
  catch{throw Error('CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE');}
 };
}

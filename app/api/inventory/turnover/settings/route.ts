import {GetCommand,PutCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '@/lib/inventory/categoryPersistence';
import {reply,turnoverAdmin} from '@/lib/inventory/turnover/api';
import {validTurnoverOverrides} from '@/lib/inventory/turnover/settings';

export const dynamic='force-dynamic';
const key={scope:'turnover-settings',id:'current'};
const table=()=>inventoryTable('InventoryAnalysisMetadata');
export async function GET() {
  if (!await turnoverAdmin()) return reply({error:'forbidden'},403);
  try {
    const {Item}=await inventoryDdb.send(new GetCommand({TableName:table(),Key:key,ConsistentRead:true}));
    if (!Item) return reply({revision:0,overrides:{}});
    const overrides=JSON.parse(Item.valueJson);
    if (!Number.isSafeInteger(Item.revision)||Item.revision<1||!validTurnoverOverrides(overrides)) throw Error('settings_invalid');
    return reply({revision:Item.revision,overrides});
  } catch {return reply({error:'settings_unavailable'},503);}
}

export async function PUT(request:Request) {
  const owner=await turnoverAdmin();
  if (!owner) return reply({error:'forbidden'},403);
  const origin=request.headers.get('origin'), site=request.headers.get('sec-fetch-site');
  if ((origin && origin!==new URL(request.url).origin) || (site && site!=='same-origin' && site!=='none')) return reply({error:'origin'},403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({error:'type'},415);
  const max=16*1024;
  if (Number(request.headers.get('content-length'))>max) return reply({error:'size'},413);
  const reader=request.body?.getReader();
  if (!reader) return reply({error:'empty'},400);
  const chunks:Uint8Array[]=[];
  let size=0,input;
  try {
    for (;;) {
      const data=await reader.read();
      if (data.done) break;
      size+=data.value.length;
      if (size>max) {await reader.cancel();return reply({error:'size'},413);}
      chunks.push(data.value);
    }
    input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {return reply({error:'json'},400);}
  if (!input || !Number.isSafeInteger(input.revision)||input.revision<0||input.revision>=2147483647||
      !validTurnoverOverrides(input.overrides)) return reply({error:'invalid_settings'},400);
  const revision=input.revision+1;
  try {
    await inventoryDdb.send(new PutCommand({TableName:table(),
      Item:{...key,revision,valueJson:JSON.stringify(input.overrides),changedBy:owner,changedAt:new Date().toISOString()},
      ConditionExpression:input.revision===0?'attribute_not_exists(#id)':'#rev = :expected',
      ExpressionAttributeNames:input.revision===0?{'#id':'id'}:{'#rev':'revision'},
      ExpressionAttributeValues:input.revision===0?undefined:{':expected':input.revision}}));
    return reply({revision});
  } catch (err) {
    if (err instanceof Error && err.name==='ConditionalCheckFailedException') return reply({error:'changed'},409);
    return reply({error:'settings_unavailable'},503);
  }
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {GetCommand,TransactWriteCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {createInventoryPersistence} from './categoryPersistenceCore';
import {applyInventoryUpdateExpression} from './historyTransaction';
import {sourceDatePatch,sourceDatesUpdate} from '../zaico/transition/sourceDates';
import type {V2Inventory} from '../zaico/transition/v2Client';

const original='2026-10-01T00:00:00.000Z';
function harness(){
  let row:Record<string,unknown>={id:'one',name:'椅子',quantity:1,categoryIds:[],barcode:'123',
    customFields:JSON.stringify({wholesalePrice:1000}),images:[{key:'photo',thumbnailKey:'old'}],
    updatedAt:original,listUpdatedAt:original,listingPartition:'ACTIVE'};
  let writes=0;
  const commands:NonNullable<NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']>[number]['Update']>[]=[];
  const db={send:async(command:unknown)=>{
    if(command instanceof GetCommand)return {Item:structuredClone(row)};
    if(command instanceof TransactWriteCommand){
      writes++;
      for(const write of command.input.TransactItems??[])if(write.Update?.TableName==='Inventory')
        {commands.push(write.Update);row=applyInventoryUpdateExpression(row,write.Update);}
      return {};
    }
    throw Error('Unexpected database operation');
  }} as unknown as DynamoDBDocumentClient;
  const store=createInventoryPersistence(db,model=>model);
  return {commands,get row(){return row;},get writes(){return writes;},
    save:(patch:Record<string,unknown>)=>store.persistInventoryWithCategories({id:'one',...patch},String(row.updatedAt))};
}

test('shared persistence advances genuine BELLO edits, including custom wholesale amounts',async()=>{
  const h=harness();
  await h.save({customFields:JSON.stringify({wholesalePrice:2400})});
  assert.ok(String(h.row.listUpdatedAt)>original);
  assert.equal(JSON.parse(String(h.row.customFields)).wholesalePrice,2400);
  const amountDate=h.row.listUpdatedAt;
  await h.save({note:'確認済み'});
  assert.ok(String(h.row.listUpdatedAt)>String(amountDate));
  assert.equal(h.row.revision,2);
});

test('unchanged persisted nulls and normalized barcodes do not manufacture product edits',async()=>{
  const h=harness();h.row.salePrice=null;
  await h.save({zaicoSnapshotJson:'{}'});
  assert.equal(h.row.listUpdatedAt,original);
  assert.equal(h.row.salePrice,null);
  await h.save({barcode:' 123 '});
  assert.equal(h.writes,1);
  const write=h.commands[0];
  assert.ok(!Object.values(write.ExpressionAttributeNames!).includes('listUpdatedAt'));
});

test('timestamp writes fence the observed product date independently of the database version',async()=>{
  const h=harness();await h.save({note:'genuine edit'});
  const write=h.commands[0];
  assert.match(write.ConditionExpression!,/#observedListDate = :observedListDate/);
  assert.equal(write.ExpressionAttributeValues![':observedListDate'],original);
  const local:Record<string,unknown>={...h.row,sourceSystem:'ZAICO',sourceInventoryId:'1'};
  const remote={id:1,update_date:'2099-01-01T00:00:00Z'} as V2Inventory;
  const source=sourceDatesUpdate('Inventory',local,remote,true)!;
  assert.match(source.ConditionExpression!,/#observedListDate = :observedListDate/);
  assert.equal(source.ExpressionAttributeValues![':observedListDate'],h.row.listUpdatedAt);
  const absent={...local};delete absent.listUpdatedAt;
  assert.match(sourceDatesUpdate('Inventory',absent,remote,true)!.ConditionExpression!,/attribute_not_exists\(#observedListDate\)/);
});

test('no-op, provenance, snapshot, and derived image maintenance preserve product order',async()=>{
  const h=harness();
  await h.save({name:'椅子',listUpdatedAt:'2026-12-01T00:00:00.000Z'});
  assert.equal(h.writes,0);
  await h.save({zaicoSnapshotJson:'{}',listUpdatedAt:'2026-12-01T00:00:00.000Z'});
  await h.save({customFields:JSON.stringify({wholesalePrice:1000,__belloEditedFields:['name']})});
  await h.save({images:[{key:'photo',thumbnailKey:'new'}]});
  assert.equal(h.row.listUpdatedAt,original);
  assert.equal(h.row.revision,undefined);
  assert.equal(h.writes,3);
});

test('explicit imported product timestamps survive genuine saves and index repair',async()=>{
  const h=harness(),imported='2026-09-20T00:00:00.000Z';
  await h.save({note:'imported correction',listUpdatedAt:imported});
  assert.equal(h.row.listUpdatedAt,imported);
  delete h.row.listUpdatedAt;
  await h.save({listUpdatedAt:original});
  assert.equal(h.row.listUpdatedAt,original);
});

test('barcode changes advance product time, clears work, and identical empty values stay no-op',async()=>{
  const h=harness();
  await h.save({barcode:'456'});assert.ok(String(h.row.listUpdatedAt)>original);
  await h.save({note:null});assert.equal(h.writes,1);
  await h.save({barcode:null});assert.equal(h.row.barcode,undefined);assert.equal(h.writes,2);
});

test('ZAICO idle date reconciliation preserves the latest genuine edit on either side',()=>{
  const local={id:'one',sourceSystem:'ZAICO',sourceInventoryId:'1',updatedAt:'2026-12-15T00:00:00Z',listUpdatedAt:'2026-12-10T00:00:00.000Z'};
  const remote={id:1,update_date:'2026-12-01T00:00:00Z',updated_at:'2026-12-15T01:00:00Z'} as V2Inventory;
  assert.deepEqual(sourceDatePatch(local,remote,true),{});
  assert.equal(sourceDatesUpdate('Inventory',local,remote,true),null);
  remote.update_date='2026-12-12T00:00:00Z';
  assert.equal(sourceDatePatch(local,remote,true).listUpdatedAt,'2026-12-12T00:00:00.000Z');
  assert.deepEqual(sourceDatePatch(local,remote,false),{});
  const update=sourceDatesUpdate('Inventory',local,remote,true)!;
  assert.equal(update.ExpressionAttributeValues?.[':version'],local.updatedAt);
  assert.ok(update.ConditionExpression?.includes('outboundBatchId'));
  assert.equal(sourceDatePatch({...local,listUpdatedAt:undefined},remote,true).listUpdatedAt,'2026-12-12T00:00:00.000Z');
  assert.deepEqual(sourceDatePatch(local,{...remote,update_date:'invalid',updated_at:'invalid'},true),{});
});

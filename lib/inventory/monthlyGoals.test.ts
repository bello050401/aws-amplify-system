import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GetCommand,TransactWriteCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {calculateGoals,emptyGoals,goalFields,parseGoalNumber,validGoals,type MonthlyGoals,type GoalField} from './monthlyGoals';
import {createMonthlyGoalsStore} from './monthlyGoalsStore';
const full={sales:1000000,costRate:40,months:2.5,inventory:1000000};
const target=(derived:GoalField):MonthlyGoals=>({derived,inputs:{...full,[derived]:null}});
test('any three derive the fourth and preserve originals',()=>{for(const field of goalFields){const input=target(field);const result=calculateGoals(input);assert.equal(result.error,null);assert.equal(result.values[field],full[field]);assert.equal(input.inputs[field],null);}});
test('missing is distinct from zero and unsafe division never yields infinity',()=>{
  assert.notEqual(calculateGoals(emptyGoals()).error,null);
  const zero=target('inventory');zero.inputs.sales=0;assert.equal(calculateGoals(zero).values.inventory,0);assert.equal(calculateGoals(zero).error,null);
  for(const field of ['sales','costRate','months'] as const){const g=target(field);g.inputs[field==='sales'?'costRate':'sales']=0;assert.notEqual(calculateGoals(g).error,null);assert.equal(calculateGoals(g).values[field],null);}
});
test('Japanese numbers, decimals and input validation',()=>{
  assert.equal(parseGoalNumber('１，０００．５'),1000.5);assert.equal(parseGoalNumber(''),null);assert.equal(parseGoalNumber('0'),0);assert.ok(Number.isNaN(parseGoalNumber('abc')));
  const g=target('inventory');assert.equal(validGoals(g),true);g.inputs.costRate=101;assert.equal(validGoals(g),true);assert.equal(calculateGoals(g).values.inventory,2525000);
  g.inputs.costRate=NaN;assert.equal(validGoals(g),false);assert.equal(validGoals({...target('inventory'),inputs:full}),false);
  const high=target('costRate');high.inputs.inventory=1e12;assert.equal(calculateGoals(high).values.costRate,40000000);
  high.inputs.sales=0.00000001;assert.notEqual(calculateGoals(high).error,null);
});
test('month-scoped consistent reads, CAS transaction and immutable audit',async()=>{
  const records=new Map<string,Record<string,unknown>>();const commands:unknown[]=[];
  const db={send:async(command:GetCommand|TransactWriteCommand)=>{
    commands.push(command);if(command instanceof GetCommand){assert.equal(command.input.ConsistentRead,true);return {Item:records.get(JSON.stringify(command.input.Key))};}
    const writes=command.input.TransactItems!;assert.equal(writes.length,2);
    const first=writes[0].Put!,history=writes[1].Put!;const current=records.get(JSON.stringify({scope:first.Item!.scope,id:first.Item!.id}));
    if(first.ExpressionAttributeValues?current?.revision!==first.ExpressionAttributeValues[':expected']:!!current)throw {name:'TransactionCanceledException',CancellationReasons:[{Code:'ConditionalCheckFailed'}]};
    for(const w of writes){const item=w.Put!.Item!;records.set(JSON.stringify({scope:item.scope,id:item.id}),item);}
    assert.match(String(history.Item!.scope),/^audit:sales-goals:/);assert.equal(history.ConditionExpression,'attribute_not_exists(id)');return {};
  }} as unknown as Pick<DynamoDBDocumentClient,'send'>;
  const store=createMonthlyGoalsStore(db,'metadata');assert.equal((await store.read('2026-12')).goals,null);
  assert.equal((await store.save('2026-12',0,target('inventory'),'admin')).status,'ok');
  assert.deepEqual((await store.read('2026-12')).goals,target('inventory'));assert.equal((await store.read('2027-01')).revision,0);
  assert.equal((await store.save('2026-12',0,target('sales'),'admin')).status,'conflict');assert.equal((await store.save('2026-12',1,target('sales'),'admin')).status,'ok');
  assert.equal(records.size,3);assert.equal((await store.read('2026-12')).revision,2);
  const before=commands.length;assert.equal((await store.save('invalid',0,target('inventory'),'admin')).status,'invalid');assert.equal((await store.save('2026-12',2,emptyGoals(),'admin')).status,'invalid');assert.equal(commands.length,before);
});

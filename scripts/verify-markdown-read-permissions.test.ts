import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync('amplify/backend.ts','utf8');
const workflowArn='arn:aws:dynamodb:us-west-2:203918843421:table/BelloEconveniWorkflow';
function policies(){
 const worker=source.split(/\r?\n/).find(line=>line.startsWith('saleAutomation.addToRolePolicy(')&&line.includes('table/BelloEconveniWorkflow'))!;
 const web=source.split(/\r?\n/).find(line=>line.includes("new ManagedPolicy(saleStack,'ConfirmedSaleQueueWebInvoke'"))!;
 assert.ok(worker&&web,'Use the actual existing worker and web policy statements.');
 const workerPolicies:{actions:string[];resources:string[]}[]=[],webPolicies:{roles:string[];statements:{actions:string[];resources:string[]}[]}[]=[];
 class Statement{constructor(config:object){Object.assign(this,config);}}
 class Managed{constructor(_stack:unknown,_name:string,config:typeof webPolicies[number]){webPolicies.push(config);}}
 vm.runInNewContext(worker+'\n'+web,{saleAutomation:{functionArn:'arn:aws:lambda:us-west-2:203918843421:function:existing-worker',addToRolePolicy:(p:typeof workerPolicies[number])=>workerPolicies.push(p)},purchaseStack:{region:'us-west-2',account:'203918843421'},purchaseTable:{tableArn:'arn:aws:dynamodb:us-west-2:203918843421:table/existing-candidates'},saleStack:{},PolicyStatement:Statement,ManagedPolicy:Managed,Role:{fromRoleName:(_s:unknown,_id:string,name:string)=>name}});
 return {workerPolicies,webPolicies};
}
test('staff list can batch-read workflow cache/locks through the existing exact-table web policy',()=>{
 const {webPolicies}=policies();assert.deepEqual(Array.from(webPolicies[0].roles),['BelloAmplifyStagingComputeRole']);
 const batch=webPolicies[0].statements.find(p=>p.actions.includes('dynamodb:BatchGetItem'))!;
 assert.deepEqual(Array.from(batch.actions),['dynamodb:BatchGetItem']);
 assert.deepEqual(Array.from(batch.resources).sort(),['arn:aws:dynamodb:us-west-2:203918843421:table/existing-candidates',workflowArn].sort());
});
test('existing worker receives the same missing batch-read action without additional resources or write actions',()=>{
 const {workerPolicies}=policies();assert.deepEqual(Array.from(workerPolicies[0].resources),[workflowArn]);
 assert.deepEqual(Array.from(workerPolicies[0].actions).sort(),['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Scan','dynamodb:Query','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:ConditionCheckItem'].sort());
});

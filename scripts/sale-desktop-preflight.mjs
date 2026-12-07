import fs from 'node:fs';
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,ScanCommand,BatchGetCommand} from '@aws-sdk/lib-dynamodb';
import {fromIni} from '@aws-sdk/credential-providers';
import {desktopPreflight} from '../lib/saleCandidates/desktopPreflight.mjs';

// Existing maintainer AWS profile; no credentials/cookies are copied or stored.
// This command only reads durable receipts. It never starts a browser/model.
const args=process.argv.slice(2),output=args[0];
let db;
try{
  if(args.length!==1||!output)throw Error('PREFLIGHT_OUTPUTS_REQUIRED');
  const cfg=JSON.parse(fs.readFileSync(output,'utf8')),table=cfg.custom?.saleCandidates?.tableName;
  if(typeof table!=='string'||!table.startsWith('amplify-'))throw Error('PREFLIGHT_CONFIG_INVALID');
  db=DynamoDBDocumentClient.from(new DynamoDBClient({region:cfg.auth?.aws_region??'us-west-2',credentials:fromIni({profile:'Bello'}),maxAttempts:2}));
  const send=command=>db.send(command,{abortSignal:AbortSignal.timeout(15000)});
  function project(fields){const names=Object.fromEntries(fields.split(',').map((field,i)=>['#f'+i,field]));return {ProjectionExpression:Object.keys(names).join(','),ExpressionAttributeNames:names};}
  async function scan(input){
    const rows=[];let key;
    for(let page=0;page<100;page++){
      const projection=project(input.fields);const {fields,...query}=input;
      const result=await send(new ScanCommand({...query,...projection,ExpressionAttributeNames:{...projection.ExpressionAttributeNames,...query.ExpressionAttributeNames},Limit:100,ConsistentRead:true,ExclusiveStartKey:key}));
      rows.push(...result.Items??[]);key=result.LastEvaluatedKey;
      if(!key)return rows;
    }
    throw Error('PREFLIGHT_PAGE_BUDGET');
  }
  const [jobs,automaticJobs]=await Promise.all([
    scan({TableName:'BelloEconveniWorkflow',FilterExpression:'begins_with(pk,:p)',ExpressionAttributeValues:{':p':'SALE_DESKTOP#'},fields:'id,candidateId,purpose,state,createdAt,updatedAt,nextAt,attempts,leaseUntil,writeStartedAt,lastIssue,reason,inventoryId,targetQuantity,stockSnapshot,orderId,orderLineId'}),
    scan({TableName:table,FilterExpression:'begins_with(id,:p) AND #s=:s AND (#r=:missing OR #r=:changed)',ExpressionAttributeValues:{':p':'AUTO:',':s':'SALE_AUTO_ATTENTION',':missing':'NOT_UNIQUE',':changed':'SALE_BINDING_LISTING_CHANGED'},fields:'id,candidateId,state,reason,saleAt,bindingRecoveryVersion,updatedAt',ExpressionAttributeNames:{'#s':'state','#r':'reason'}}),
  ]);
  const ids=[...new Set([...jobs,...automaticJobs].map(j=>j.candidateId))];
  if(ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))throw Error('PREFLIGHT_RECEIPT_INVALID');
  const candidates=[];
  for(let start=0;start<ids.length;start+=100){
    const result=await send(new BatchGetCommand({RequestItems:{[table]:{Keys:ids.slice(start,start+100).map(id=>({id})),ConsistentRead:true,...project('id,state,channel,source,orderId,orderLineId,result,deletedAt,externalListingId,receivedAt,yahooAuthenticatedWonAt,senderAuthenticated')}}}));
    if(Object.keys(result.UnprocessedKeys??{}).length)throw Error('PREFLIGHT_UNPROCESSED');
    candidates.push(...result.Responses?.[table]??[]);
  }
  const result=desktopPreflight({jobs,candidates,automaticJobs});
  console.log(JSON.stringify({schemaVersion:1,checkedAt:new Date().toISOString(),...result,readOnly:true,browserStarted:false,authority:'NORMAL_UI_GUARDS_REQUIRED'}));
}catch(error){
  // Never expose AWS diagnostic bodies, record data or credentials.
  const known=/^PREFLIGHT_[A-Z_]+$/.test(error?.message??'');
  console.log(JSON.stringify({schemaVersion:1,status:'UNKNOWN',ready:null,readOnly:true,browserStarted:false,reason:known?error.message:'PREFLIGHT_READ_FAILED',errorClass:/^[A-Za-z][A-Za-z0-9]{0,80}$/.test(error?.name??'')?error.name:'Error'}));
  process.exitCode=2;
}finally{db?.destroy();}

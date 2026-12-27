import { defineBackend } from "@aws-amplify/backend";
import { wholesaleRuntimePolicies } from './wholesale-runtime-policy';
import {configureDesktopWakeApi} from './desktop-wake-api';
import { AspectPriority, Aspects, CfnResource, Duration, RemovalPolicy, SecretValue, Stack } from "aws-cdk-lib";
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { Topic } from "aws-cdk-lib/aws-sns";
import {Rule,Schedule,RuleTargetInput} from 'aws-cdk-lib/aws-events';
import {LambdaFunction} from 'aws-cdk-lib/aws-events-targets';
import { LogRetention, RetentionDays } from "aws-cdk-lib/aws-logs";
import { AttributeType, BillingMode, Table, TableEncryption, StreamViewType } from "aws-cdk-lib/aws-dynamodb";
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Runtime, LayerVersion, StartingPosition, FilterCriteria } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource, SqsDlq, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import path from 'node:path';
import {Construct} from 'constructs';
import { COMPACT_SEARCH_INDEX, COMPACT_SEARCH_FIELDS } from './compactSearchIndex';
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Effect, ManagedPolicy, Policy, PolicyStatement, Role } from "aws-cdk-lib/aws-iam";
import { auth } from "./auth/resource";
import { data } from "./data/resource";
import { storage } from "./storage/resource";
import { generateSku } from "./functions/generate-sku/resource";
import { pricingScheduler } from "./functions/pricing-scheduler/resource";
import { imageProcessingWorker } from "./functions/image-processing-worker/resource";
import { zaicoSyncWorker } from "./functions/zaico-sync-worker/resource";
import { integrityMonitor } from "./functions/integrity-monitor/resource";
import { salesAggregateScheduler } from "./functions/sales-aggregate-scheduler/resource";
import { mediaMaintenance } from "./functions/media-maintenance/resource";
import { invoiceIssuer } from './functions/invoice-issuer/resource';
import {purchaseNotifications} from './functions/purchase-notifications/resource';
import {yahooPaymentReconciler} from './functions/yahoo-payment-reconciler/resource';

/**
 * Amplify Gen2 backend definition.
 *
 * This app now backs two systems sharing one Auth + one Data API:
 *   - The BASE feature-page generator (Phase 1, unchanged).
 *   - BELLO Inventory (Phase 2 backend foundation added here: new
 *     ADMIN/EDITOR/VIEWER Cognito groups in `auth`, new Inventory-area
 *     models in `data`, and this new `storage` for inventory images).
 *     `generateSku` (added for SKU auto-numbering) is a plain Amplify
 *     Function, not an `a.model()` — see below for the raw CDK table it
 *     needs, which is why it's provisioned here instead of in data/resource.ts.
 *
 * The BASE API and AI provider integrations still run as server-side
 * Next.js route handlers (see app/api/**) rather than as Amplify
 * Functions, so secrets (BASE_CLIENT_SECRET, ANTHROPIC_API_KEY, etc.)
 * live in the Next.js server runtime's environment, never in the client
 * bundle and never in this backend definition.
 */
const backend = defineBackend({
  auth,
  data,
  storage,
  generateSku,
  pricingScheduler,
  imageProcessingWorker,
  zaicoSyncWorker,
  integrityMonitor,
  salesAggregateScheduler,
  mediaMaintenance,
  invoiceIssuer,
  purchaseNotifications,
  yahooPaymentReconciler,
});

// Inventory edit results are separate from inventory data. Only field deltas are
// retained on each Inventory item; preview/results expire after seven days.
// Keep the transaction participants and their writers in the Inventory nested
// stack; mutual IAM references across separate stacks would form a CFN cycle.
const inventoryEditsStack=new Construct(backend.data.resources.tables.Inventory,'InventoryEdits');
const inventoryEditsTable=new Table(inventoryEditsStack,'Jobs',{partitionKey:{name:'pk',type:AttributeType.STRING},sortKey:{name:'sk',type:AttributeType.STRING},billingMode:BillingMode.PAY_PER_REQUEST,encryption:TableEncryption.AWS_MANAGED,timeToLiveAttribute:'ttl',removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecoverySpecification:{pointInTimeRecoveryEnabled:true}});
inventoryEditsTable.addGlobalSecondaryIndex({indexName:'ByKind',partitionKey:{name:'kind',type:AttributeType.STRING},sortKey:{name:'createdAt',type:AttributeType.STRING}});
const inventoryEditCleanup=new NodejsFunction(inventoryEditsStack,'Cleanup',{entry:path.resolve('amplify/functions/inventory-edit-worker/cleanup.ts'),handler:'handler',runtime:Runtime.NODEJS_22_X,timeout:Duration.seconds(90),memorySize:256,logRetention:RetentionDays.ONE_MONTH,bundling:{minify:true,sourceMap:false},environment:{INVENTORY_EDIT_JOBS_TABLE:inventoryEditsTable.tableName}});
inventoryEditsTable.grantReadWriteData(inventoryEditCleanup);
new Rule(inventoryEditsStack,'CleanupSchedule',{schedule:Schedule.rate(Duration.days(1)),targets:[new LambdaFunction(inventoryEditCleanup,{retryAttempts:1})]});
const inventoryEditsFailed=new Queue(inventoryEditsStack,'Failed',{retentionPeriod:Duration.days(14),enforceSSL:true});
const inventoryEditsQueue=new Queue(inventoryEditsStack,'Queue',{visibilityTimeout:Duration.seconds(1080),retentionPeriod:Duration.days(7),enforceSSL:true,deadLetterQueue:{queue:inventoryEditsFailed,maxReceiveCount:4}});
const inventoryEditWorker=new NodejsFunction(inventoryEditsStack,'Worker',{entry:path.resolve('amplify/functions/inventory-edit-worker/handler.ts'),handler:'handler',runtime:Runtime.NODEJS_22_X,timeout:Duration.seconds(180),memorySize:512,logRetention:RetentionDays.ONE_MONTH,bundling:{minify:true,sourceMap:false},environment:{INVENTORY_EDIT_JOBS_TABLE:inventoryEditsTable.tableName,USER_POOL_ID:backend.auth.resources.userPool.userPoolId,...Object.fromEntries(['Inventory','InventoryCategory','InventoryHistory','Category','Location','CustomFieldDefinition'].map(name=>[name+'_TABLE',backend.data.resources.tables[name].tableName]))}});
inventoryEditsTable.grantReadWriteData(inventoryEditWorker);
inventoryEditWorker.addEnvironment('INVENTORY_EDIT_QUEUE_URL',inventoryEditsQueue.queueUrl);
inventoryEditsQueue.grantSendMessages(inventoryEditWorker);
inventoryEditWorker.addEnvironment('INVENTORY_BUCKET',backend.storage.resources.bucket.bucketName);
backend.storage.resources.bucket.grantRead(inventoryEditWorker,'inventory/*');
for(const name of ['Inventory','InventoryCategory','InventoryHistory'])backend.data.resources.tables[name].grantReadWriteData(inventoryEditWorker);
backend.data.resources.tables.Category.grantReadData(inventoryEditWorker);
backend.data.resources.tables.Location.grantReadData(inventoryEditWorker);
backend.data.resources.tables.CustomFieldDefinition.grantReadData(inventoryEditWorker);
inventoryEditWorker.addToRolePolicy(new PolicyStatement({actions:['cognito-idp:AdminGetUser','cognito-idp:AdminListGroupsForUser'],resources:[backend.auth.resources.userPool.userPoolArn]}));
inventoryEditWorker.addEventSource(new SqsEventSource(inventoryEditsQueue,{batchSize:1,reportBatchItemFailures:true,maxConcurrency:2}));
new Alarm(inventoryEditsStack,'FailedJobs',{metric:inventoryEditsFailed.metricApproximateNumberOfMessagesVisible({period:Duration.minutes(5)}),threshold:1,evaluationPeriods:1,treatMissingData:TreatMissingData.NOT_BREACHING});
// The shared SSR role is at its inline-policy and managed-policy-count limits.
// Exact edit resources are included in its existing Inventory managed policy below.
backend.addOutput({custom:{inventoryEdits:{table:inventoryEditsTable.tableName,inventoryTable:backend.data.resources.tables.Inventory.tableName,queueUrl:inventoryEditsQueue.queueUrl,region:Stack.of(inventoryEditsStack).region}}});
function grantInventoryHistoryReferences(fn:NodejsFunction){
 fn.addEnvironment('INVENTORY_EDIT_JOBS_TABLE',inventoryEditsTable.tableName);
 fn.addEnvironment('INVENTORY_HISTORY_TABLE',backend.data.resources.tables.Inventory.tableName);
 fn.addToRolePolicy(new PolicyStatement({actions:['dynamodb:PutItem','dynamodb:DeleteItem'],resources:[inventoryEditsTable.tableArn]}));
}
grantInventoryHistoryReferences(inventoryEditWorker);
for(const fn of [backend.zaicoSyncWorker,backend.yahooPaymentReconciler]){
 fn.addEnvironment('INVENTORY_EDIT_JOBS_TABLE',inventoryEditsTable.tableName);
 fn.addEnvironment('INVENTORY_HISTORY_TABLE',backend.data.resources.tables.Inventory.tableName);
 fn.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:PutItem','dynamodb:DeleteItem'],resources:[inventoryEditsTable.tableArn]}));
}

const purchaseStack=backend.createStack('PurchaseNotifications');
// Keep the longer Gmail recovery window separate. BASE_IMPORT_LOCK serializes overlapping polls.
new Rule(Stack.of(backend.purchaseNotifications.resources.lambda),'RecentSaleMailMinutePoll',{
 schedule:Schedule.rate(Duration.minutes(1)),
 targets:[new LambdaFunction(backend.purchaseNotifications.resources.lambda,{retryAttempts:0,event:RuleTargetInput.fromObject({source:'mail-minute'})})]
});
new Rule(Stack.of(backend.purchaseNotifications.resources.lambda),'BaseOrdersMinutePoll',{
 schedule:Schedule.rate(Duration.minutes(1)),
 targets:[new LambdaFunction(backend.purchaseNotifications.resources.lambda,{retryAttempts:0,event:RuleTargetInput.fromObject({source:'base-minute'})})]
});
const purchaseTable=new Table(purchaseStack,'Candidates',{partitionKey:{name:'id',type:AttributeType.STRING},billingMode:BillingMode.PAY_PER_REQUEST,encryption:TableEncryption.AWS_MANAGED,timeToLiveAttribute:'ttl',removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecoverySpecification:{pointInTimeRecoveryEnabled:true}});
purchaseTable.addGlobalSecondaryIndex({indexName:'ByState',partitionKey:{name:'state',type:AttributeType.STRING},sortKey:{name:'receivedAt',type:AttributeType.STRING}});
// The mail reader cannot edit inventory. Payment reconciliation has no mail/EC credentials.
backend.yahooPaymentReconciler.addEnvironment('SALE_CANDIDATES_TABLE',purchaseTable.tableName);
backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem'],resources:[purchaseTable.tableArn,purchaseTable.tableArn+'/index/ByState']}));
for(const [model,actions] of Object.entries({Inventory:['dynamodb:GetItem','dynamodb:UpdateItem','dynamodb:PutItem'],Category:['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Scan','dynamodb:ConditionCheckItem'],InventoryCategory:['dynamodb:PutItem','dynamodb:DeleteItem'],InventoryHistory:['dynamodb:GetItem','dynamodb:PutItem']})){
 const modelTable=backend.data.resources.tables[model];
 backend.yahooPaymentReconciler.addEnvironment(model+'_TABLE',modelTable.tableName);
 backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions,resources:[modelTable.tableArn]}));
}
backend.generateSku.resources.lambda.grantInvoke(backend.yahooPaymentReconciler.resources.lambda);
backend.yahooPaymentReconciler.addEnvironment('GENERATE_SKU_FUNCTION_NAME',backend.generateSku.resources.lambda.functionName);
backend.yahooPaymentReconciler.addEnvironment('INVENTORY_BUCKET',backend.storage.resources.bucket.bucketName);
backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:GetObject'],resources:[backend.storage.resources.bucket.arnForObjects('inventory/*')]}));
backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:PutObject','s3:DeleteObject'],resources:[backend.storage.resources.bucket.arnForObjects('inventory/yahoo-payment/*')]}));
if(process.env.PHOTO_REGISTRATION_TABLE_NAME&&process.env.PHOTO_REGISTRATION_BUCKET_NAME){
 const photoTable=process.env.PHOTO_REGISTRATION_TABLE_NAME,photoBucket=process.env.PHOTO_REGISTRATION_BUCKET_NAME;
 backend.yahooPaymentReconciler.addEnvironment('PHOTO_REGISTRATION_TABLE_NAME',photoTable);
 backend.yahooPaymentReconciler.addEnvironment('PHOTO_REGISTRATION_BUCKET_NAME',photoBucket);
 backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query'],resources:[`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/${photoTable}`,`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/${photoTable}/index/GSI2`]}));
 backend.yahooPaymentReconciler.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:GetObject'],resources:[`arn:aws:s3:::${photoBucket}/photo-batches/*/processed/*`,`arn:aws:s3:::${photoBucket}/photo-batches/*/thumbnail/*`]}));
}
backend.yahooPaymentReconciler.resources.lambda.grantInvoke(backend.purchaseNotifications.resources.lambda);
backend.purchaseNotifications.addEnvironment('YAHOO_PAYMENT_FUNCTION',backend.yahooPaymentReconciler.resources.lambda.functionName);
purchaseTable.grantReadWriteData(backend.purchaseNotifications.resources.lambda);
backend.purchaseNotifications.addEnvironment('SALE_CANDIDATES_TABLE',purchaseTable.tableName);
// Topic is opt-in until the authenticated subscription and Hosting environment
// are configured. The existing schedule renews daily and recovers missed mail.
if(process.env.GMAIL_WATCH_TOPIC){
 backend.purchaseNotifications.addEnvironment('GMAIL_WATCH_TOPIC',process.env.GMAIL_WATCH_TOPIC);
 backend.purchaseNotifications.addEnvironment('GMAIL_PUSH_MAILBOX',process.env.GMAIL_PUSH_MAILBOX||'bello050401@gmail.com');
}
backend.purchaseNotifications.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:UpdateItem'],resources:[backend.data.resources.tables['BaseOAuthToken'].tableArn]}));
backend.purchaseNotifications.addEnvironment('BASE_OAUTH_TOKEN_TABLE_NAME',backend.data.resources.tables['BaseOAuthToken'].tableName);
backend.purchaseNotifications.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[`arn:aws:secretsmanager:us-west-2:${purchaseStack.account}:secret:bello/base-app-credentials-*`]}));
backend.invoiceIssuer.addEnvironment('SALE_CANDIDATES_TABLE',purchaseTable.tableName);
backend.invoiceIssuer.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:PutItem'],resources:[purchaseTable.tableArn]}));
backend.purchaseNotifications.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[`arn:aws:secretsmanager:us-west-2:${purchaseStack.account}:secret:bello/gmail-oauth-*`]}));
if(process.env.AWS_APP_ID==='d4hkkg7dty2du'&&process.env.AWS_BRANCH==='claude/inventory-management-system-5vbvc7'){
 new ManagedPolicy(backend.purchaseNotifications.resources.lambda,'WebAccess',{roles:[Role.fromRoleName(backend.purchaseNotifications.resources.lambda,'WebRuntime','BelloAmplifyStagingComputeRole')],statements:[
  new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:Query','dynamodb:Scan'],resources:[purchaseTable.tableArn,purchaseTable.tableArn+'/index/ByState']}),
  new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:UpdateItem'],resources:[backend.data.resources.tables['BaseOAuthToken'].tableArn]}),
  new PolicyStatement({actions:['dynamodb:Scan'],resources:[backend.data.resources.tables['ChannelListing'].tableArn,backend.data.resources.tables['YahooAuctionListing'].tableArn]}),
  ...wholesaleRuntimePolicies(backend.data.resources.tables['ChannelListing'].tableArn,backend.data.resources.tables['YahooAuctionListing'].tableArn,purchaseTable.tableArn),
  new PolicyStatement({actions:['secretsmanager:GetSecretValue','secretsmanager:PutSecretValue'],resources:[`arn:aws:secretsmanager:us-west-2:${purchaseStack.account}:secret:bello/gmail-oauth-*`]}),
  new PolicyStatement({actions:['lambda:InvokeFunction'],resources:[backend.purchaseNotifications.resources.lambda.functionArn]})
 ]});
}
backend.addOutput({custom:{saleCandidates:{tableName:purchaseTable.tableName,functionName:backend.purchaseNotifications.resources.lambda.functionName}}});

// Private worker only: no Function URL, API key, browser auth impersonation, or customer-message permissions.
// Deployment does not enable writes; AUTOMATION_CONFIG is switched only after acceptance checks.
const saleStack=Stack.of(backend.data.resources.tables.Inventory);
const saleAutomation=new NodejsFunction(saleStack,'SaleAutomation',{
 entry:path.resolve('amplify/functions/sale-automation/handler.ts'),handler:'handler',runtime:Runtime.NODEJS_22_X,
 timeout:Duration.seconds(180),memorySize:1024,logRetention:RetentionDays.ONE_WEEK,
 bundling:{minify:true,sourceMap:false,esbuildArgs:{
  '--alias:server-only':path.resolve('amplify/functions/inquiry-runtime/server-only.ts'),
  '--alias:@/lib/amplify/dataClient':path.resolve('amplify/functions/inquiry-runtime/dataClient.ts'),
  '--alias:@/lib/inventory/mutationSession':path.resolve('amplify/functions/inquiry-runtime/webBoundary.ts'),
  '--alias:@/lib/amplify/serverUtils':path.resolve('amplify/functions/inquiry-runtime/webBoundary.ts'),
  '--alias:@/lib/saleCandidates/store':path.resolve('amplify/functions/sale-automation/store.ts'),
  '--alias:@/lib/listing/ecImage':path.resolve('amplify/functions/sale-automation/noPublishImages.ts'),
  '--alias:@/lib/listing/mercariBridge/webHttpRuntimeConfig':path.resolve('amplify/functions/sale-automation/mercariRuntimeConfig.ts'),
  '--alias:@/lib/listing/yahooAuction/webHttpRuntime':path.resolve('amplify/functions/sale-automation/yahooRuntime.ts'),
 }},
 environment:{NODE_ENV:'production',SALE_CANDIDATES_TABLE:purchaseTable.tableName,USER_POOL_ID:backend.auth.resources.userPool.userPoolId,
  CONVERSATION_TABLE_NAME:backend.data.resources.tables.Conversation.tableName,
  GENERATE_SKU_FUNCTION_NAME:backend.generateSku.resources.lambda.functionName,
  INVENTORY_BUCKET:backend.storage.resources.bucket.bucketName,
  PHOTO_REGISTRATION_TABLE_NAME:process.env.PHOTO_REGISTRATION_TABLE_NAME??'',
  PHOTO_REGISTRATION_BUCKET_NAME:process.env.PHOTO_REGISTRATION_BUCKET_NAME??'',
  MERCARI_SALE_REMOVAL_ENABLED_AT:process.env.MERCARI_SALE_REMOVAL_ENABLED_AT??'',
  BASE_MANUAL_LISTING_ENABLED:'1',EXTERNAL_WRITES_ENABLED:'BASE',BASE_REQUEST_READ_ORDERS:'1',BASE_REQUEST_WRITE_ITEMS:'1',
  BELLO_SYSTEM_ERRORS_RELEASE:/^[a-f0-9]{7,40}$/.test(process.env.AWS_COMMIT_ID||'')?process.env.AWS_COMMIT_ID!:'unknown',
 }});
// Wake the existing private worker as soon as notification import has persisted.
// Scope invocation to this function; no inventory or EC permissions on the importer.
saleAutomation.grantInvoke(backend.purchaseNotifications.resources.lambda);
const desktopWakeSubscriberFields=configureDesktopWakeApi(backend.data.resources.graphqlApi,saleAutomation.role!,process.env.BELLO_DESKTOP_SUBSCRIBER_PRINCIPAL_ARN??'');
saleAutomation.addEnvironment('DESKTOP_WAKE_GRAPHQL_URL',backend.data.resources.cfnResources.cfnGraphqlApi.attrGraphQlUrl);
backend.addOutput({custom:{desktopWake:{subscriberFields:desktopWakeSubscriberFields,probeFunctionName:saleAutomation.functionName}}});
backend.purchaseNotifications.addEnvironment('SALE_AUTOMATION_FUNCTION',saleAutomation.functionName);
purchaseTable.grantReadWriteData(saleAutomation);
// Read-only post-sale office evidence; the ZAICO worker remains the sole remote sync writer.
backend.data.resources.tables.ZaicoTransitionRecord.grantReadData(saleAutomation);
saleAutomation.addEnvironment('ZAICO_TRANSITION_TABLE_NAME',backend.data.resources.tables.ZaicoTransitionRecord.tableName);
saleAutomation.addToRolePolicy(new PolicyStatement({actions:['cognito-idp:AdminGetUser','cognito-idp:AdminListGroupsForUser'],resources:[backend.auth.resources.userPool.userPoolArn]}));
grantInventoryHistoryReferences(saleAutomation);
backend.generateSku.resources.lambda.grantInvoke(saleAutomation);
for(const name of ['Inventory','InventoryCategory','InventoryHistory','ChannelListing','BaseOAuthToken']){
 const t=backend.data.resources.tables[name];t.grantReadWriteData(saleAutomation);
 saleAutomation.addToRolePolicy(new PolicyStatement({actions:['dynamodb:Query','dynamodb:ConditionCheckItem'],resources:[t.tableArn,t.tableArn+'/index/*']}));
}
for(const name of ['Category','Location','StatusMaster','UnitMaster','CustomFieldDefinition','ListingDraft','YahooAuctionListing','MercariBridgeHttpProductLink']){
 const t=backend.data.resources.tables[name];t.grantReadData(saleAutomation);
 saleAutomation.addToRolePolicy(new PolicyStatement({actions:['dynamodb:Query'],resources:[t.tableArn+'/index/*']}));
}
saleAutomation.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Scan','dynamodb:Query','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:ConditionCheckItem'],resources:[`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/BelloEconveniWorkflow`]}));
saleAutomation.addToRolePolicy(new PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:['bello/base-app-credentials','bello/econveni-credentials','bello/yahoo-web-session-staging'].map(n=>`arn:aws:secretsmanager:${purchaseStack.region}:${purchaseStack.account}:secret:${n}-??????`)}));
saleAutomation.addToRolePolicy(new PolicyStatement({actions:['s3:GetObject'],resources:[backend.storage.resources.bucket.arnForObjects('inventory/*')]}));
saleAutomation.addToRolePolicy(new PolicyStatement({actions:['s3:PutObject','s3:DeleteObject'],resources:[backend.storage.resources.bucket.arnForObjects('inventory/yahoo-payment/*')]}));
if(process.env.PHOTO_REGISTRATION_TABLE_NAME&&process.env.PHOTO_REGISTRATION_BUCKET_NAME){
 saleAutomation.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query'],resources:[`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/${process.env.PHOTO_REGISTRATION_TABLE_NAME}`,`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/${process.env.PHOTO_REGISTRATION_TABLE_NAME}/index/GSI2`]}));
 saleAutomation.addToRolePolicy(new PolicyStatement({actions:['s3:GetObject'],resources:[`arn:aws:s3:::${process.env.PHOTO_REGISTRATION_BUCKET_NAME}/photo-batches/*/processed/*`,`arn:aws:s3:::${process.env.PHOTO_REGISTRATION_BUCKET_NAME}/photo-batches/*/thumbnail/*`]}));
}
new Rule(saleStack,'AutomaticSalesPoll',{schedule:Schedule.rate(Duration.minutes(1)),targets:[new LambdaFunction(saleAutomation,{retryAttempts:0})]});
new Rule(saleStack,'CatalogMaintenance12Hours',{schedule:Schedule.rate(Duration.hours(12)),targets:[new LambdaFunction(saleAutomation,{retryAttempts:0,event:RuleTargetInput.fromObject({mode:'CATALOG_MAINTENANCE'})})]});
if(process.env.AWS_APP_ID==='d4hkkg7dty2du'&&process.env.AWS_BRANCH==='claude/inventory-management-system-5vbvc7'){
 new ManagedPolicy(saleStack,'ConfirmedSaleQueueWebInvoke',{roles:[Role.fromRoleName(saleStack,'ConfirmedSaleWebRuntime','BelloAmplifyStagingComputeRole')],statements:[new PolicyStatement({actions:['lambda:InvokeFunction'],resources:[saleAutomation.functionArn]}),new PolicyStatement({actions:['dynamodb:BatchGetItem'],resources:[purchaseTable.tableArn,`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/BelloEconveniWorkflow`]}),new PolicyStatement({actions:['dynamodb:ConditionCheckItem'],resources:[purchaseTable.tableArn,backend.data.resources.tables.Inventory.tableArn,backend.data.resources.tables.ZaicoTransitionRecord.tableArn,`arn:aws:dynamodb:${purchaseStack.region}:${purchaseStack.account}:table/BelloEconveniWorkflow`]})]});
}
new Alarm(saleStack,'AutomaticSalesErrors',{metric:saleAutomation.metricErrors({period:Duration.minutes(5)}),threshold:1,evaluationPeriods:1,treatMissingData:TreatMissingData.NOT_BREACHING});
backend.addOutput({custom:{saleAutomation:{functionName:saleAutomation.functionName}}});

// Isolated create-only invoicing. No invoice data/PDF bucket or data model exists.
const invoiceStack=backend.createStack('InvoiceIssuance');
// Operations expire; date/last-ordinal counters have no TTL so a previously
// issued number cannot be reused. Neither record type contains invoice data.
const invoiceOperations=new Table(invoiceStack,'Operations',{partitionKey:{name:'id',type:AttributeType.STRING},billingMode:BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'ttl',removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecoverySpecification:{pointInTimeRecoveryEnabled:true}});
// Reusable names only. Invoice contents and PDFs never enter this table.
const invoiceAddressees=new Table(invoiceStack,'Addressees',{partitionKey:{name:'directory',type:AttributeType.STRING},sortKey:{name:'id',type:AttributeType.STRING},billingMode:BillingMode.PAY_PER_REQUEST,encryption:TableEncryption.AWS_MANAGED,removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecoverySpecification:{pointInTimeRecoveryEnabled:true}});
invoiceAddressees.grantReadWriteData(backend.invoiceIssuer.resources.lambda);
backend.invoiceIssuer.addEnvironment('ADDRESSEES_TABLE',invoiceAddressees.tableName);
const invoiceSecret=new Secret(invoiceStack,'Credentials',{generateSecretString:{secretStringTemplate:JSON.stringify({settingsVerified:false}),generateStringKey:'key',passwordLength:64,excludePunctuation:true}});
invoiceSecret.grantRead(backend.invoiceIssuer.resources.lambda);
invoiceSecret.grantWrite(backend.invoiceIssuer.resources.lambda);
backend.invoiceIssuer.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem'],resources:[invoiceOperations.tableArn]}));
backend.invoiceIssuer.addEnvironment('OPERATIONS_TABLE',invoiceOperations.tableName);
backend.invoiceIssuer.addEnvironment('MF_SECRET_ARN',invoiceSecret.secretArn);
backend.invoiceIssuer.addEnvironment('USER_POOL_ID',backend.auth.resources.userPool.userPoolId);
backend.invoiceIssuer.addEnvironment('USER_POOL_CLIENT_ID',backend.auth.resources.userPoolClient.userPoolClientId);
backend.invoiceIssuer.addEnvironment('OAUTH_CALLBACK','https://claude-inventory-management-system-5vbvc7.d4hkkg7dty2du.amplifyapp.com/api/invoicing/oauth/callback');
// Requests use a conditional DynamoDB lease; no reserved concurrency is required.
if(process.env.AWS_APP_ID==='d4hkkg7dty2du'&&process.env.AWS_BRANCH==='claude/inventory-management-system-5vbvc7'){
 new ManagedPolicy(backend.invoiceIssuer.resources.lambda,'InvokeOnly',{roles:[Role.fromRoleName(backend.invoiceIssuer.resources.lambda,'WebRuntime','BelloAmplifyStagingComputeRole')],statements:[new PolicyStatement({actions:['lambda:InvokeFunction'],resources:[backend.invoiceIssuer.resources.lambda.functionArn]})]});
}
backend.addOutput({custom:{invoicing:{functionName:backend.invoiceIssuer.resources.lambda.functionName,region:invoiceStack.region}}});

// Expire operational logs in their EXISTING groups. Changing logging.retention
// on these established functions creates different groups and strands old logs.
for (const fn of [backend.generateSku, backend.pricingScheduler, backend.imageProcessingWorker,
  backend.zaicoSyncWorker, backend.integrityMonitor, backend.salesAggregateScheduler]) {
  const lambda=fn.resources.lambda;
  new LogRetention(lambda,'OperationalLogRetention',{
    logGroupName:`/aws/lambda/${lambda.functionName}`, retention:RetentionDays.THREE_MONTHS,
  });
}

// A separate daily collector recovers failed deletes and abandoned uploads.
// Only immutable inventory image keys are eligible after two unused observations
// at least seven days apart; any reference read failure stops deletion entirely.
const mediaStack = backend.createStack('MediaMaintenance');
const mediaObservationTable = new Table(mediaStack, 'UnusedImageObservation', {
  partitionKey:{name:'id',type:AttributeType.STRING}, billingMode:BillingMode.PAY_PER_REQUEST,
  removalPolicy:RemovalPolicy.RETAIN,
});
mediaObservationTable.grantReadWriteData(backend.mediaMaintenance.resources.lambda);
backend.mediaMaintenance.addEnvironment('MEDIA_OBSERVATION_TABLE_NAME',mediaObservationTable.tableName);
const mediaReferenceNames:Record<string,string> = {};
for(const model of ['Inventory','ListingDraft','ChannelListing','ImageProcessingVersion','ProcessingJob','PhotoProfile','GeneratedProductPage','BelloStyleProfile','YahooAuctionPreparation','MercariBridgeHttpDraftJob','OutboundItem','BaseProductArchive','BaseItemCache','Feature','FeatureItem','KnowledgeDocument','KnowledgeDocumentRevision','MercariBridgeHttpSendAttempt']) {
  const table=backend.data.resources.tables[model];
  table.grantReadData(backend.mediaMaintenance.resources.lambda);
  mediaReferenceNames[model]=table.tableName;
}
backend.mediaMaintenance.addEnvironment('MEDIA_REFERENCE_TABLES',JSON.stringify(mediaReferenceNames));
backend.data.resources.tables.ImageProcessingVersion.grantReadWriteData(backend.mediaMaintenance.resources.lambda);
backend.mediaMaintenance.addEnvironment('MEDIA_BUCKET_NAME',backend.storage.resources.bucket.bucketName);
backend.storage.resources.bucket.grantRead(backend.mediaMaintenance.resources.lambda,'inventory/*');
backend.storage.resources.bucket.grantDelete(backend.mediaMaintenance.resources.lambda,'inventory/*');
backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:GetBucketVersioning'],resources:[backend.storage.resources.bucket.bucketArn]}));
backend.storage.resources.cfnResources.cfnBucket.lifecycleConfiguration = {
  rules:[{id:'AbortIncompleteImageUploads',status:'Enabled',abortIncompleteMultipartUpload:{daysAfterInitiation:7}},
    {id:'ZaicoTransitionBackupRetention',status:'Enabled',prefix:'zaico-transition/',expirationInDays:90}],
};
// Enable only after BOTH the web adapter and Photo Station API have the purge
// lock in applyRestore. This prevents an old API restoring a file mid-deletion.
if(process.env.PHOTO_MEDIA_CLEANUP_ENABLED==='true'){
  const photoTable=process.env.PHOTO_REGISTRATION_TABLE_NAME;
  const photoBucket=process.env.PHOTO_REGISTRATION_BUCKET_NAME;
  if(!photoTable||!photoBucket)throw Error('Photo cleanup requires the existing photo resources');
  backend.mediaMaintenance.addEnvironment('PHOTO_MEDIA_CLEANUP_ENABLED','true');
  backend.mediaMaintenance.addEnvironment('PHOTO_REGISTRATION_TABLE_NAME',photoTable);
  backend.mediaMaintenance.addEnvironment('PHOTO_REGISTRATION_BUCKET_NAME',photoBucket);
  backend.mediaMaintenance.addEnvironment('MEDIA_INVENTORY_HISTORY_TABLE_NAME',backend.data.resources.tables.InventoryHistory.tableName);
  const mediaWorkflowTable='BelloEconveniWorkflow';
  backend.mediaMaintenance.addEnvironment('MEDIA_ECONVENI_WORKFLOW_TABLE_NAME',mediaWorkflowTable);
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:ConditionCheckItem'],resources:[`arn:aws:dynamodb:${mediaStack.region}:${mediaStack.account}:table/${mediaWorkflowTable}`]}));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:DeleteItem','dynamodb:ConditionCheckItem'],resources:[backend.data.resources.tables.ListingDraft.tableArn]}));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:ConditionCheckItem'],resources:[backend.data.resources.tables.ChannelListing.tableArn]}));
  backend.data.resources.tables.InventoryHistory.grantReadData(backend.mediaMaintenance.resources.lambda);
  // Amplify exposes imported table constructs without their secondary indexes.
  // The orphan check queries deletion history and condition-checks both records
  // atomically before marking photos; table read grants alone do not cover these.
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({
    actions:['dynamodb:Query'],
    resources:[`${backend.data.resources.tables.InventoryHistory.tableArn}/index/inventoryHistoriesByInventoryIdAndChangedAt`],
  }));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({
    actions:['dynamodb:ConditionCheckItem'],
    resources:[backend.data.resources.tables.Inventory.tableArn,backend.data.resources.tables.InventoryHistory.tableArn],
  }));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['dynamodb:Scan','dynamodb:Query','dynamodb:GetItem','dynamodb:UpdateItem','dynamodb:PutItem','dynamodb:DeleteItem','dynamodb:ConditionCheckItem'],resources:[`arn:aws:dynamodb:${mediaStack.region}:${mediaStack.account}:table/${photoTable}`]}));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:ListBucketVersions'],resources:[`arn:aws:s3:::${photoBucket}`],conditions:{StringLike:{'s3:prefix':['photo-batches/*']}}}));
  backend.mediaMaintenance.resources.lambda.addToRolePolicy(new PolicyStatement({actions:['s3:DeleteObjectVersion'],resources:[`arn:aws:s3:::${photoBucket}/photo-batches/*`]}));
}

// Runtime permissions are restricted to the already authorized staging host.
// Cookie values are written directly to Secrets Manager, never to outputs or builds.
if (process.env.AWS_APP_ID === "d4hkkg7dty2du" &&
    process.env.AWS_BRANCH === "claude/inventory-management-system-5vbvc7") {
  const photoBucket = process.env.PHOTO_REGISTRATION_BUCKET_NAME;
  if(photoBucket){
    const photoWebStack=backend.createStack("PhotoWebDeletion");
    new ManagedPolicy(photoWebStack,"ExactPhotoDeletion",{
      roles:[Role.fromRoleName(photoWebStack,"RuntimeRole","BelloAmplifyStagingComputeRole")],
      statements:[
        ...(process.env.PHOTO_REGISTRATION_TABLE_NAME?[new PolicyStatement({actions:['dynamodb:BatchGetItem'],resources:[`arn:aws:dynamodb:${photoWebStack.region}:${photoWebStack.account}:table/${process.env.PHOTO_REGISTRATION_TABLE_NAME}`]})]:[]),
        new PolicyStatement({actions:["s3:ListBucketVersions"],resources:["arn:aws:s3:::"+photoBucket],conditions:{StringLike:{"s3:prefix":["photo-batches/*"]}}}),
        new PolicyStatement({actions:["s3:DeleteObjectVersion"],resources:["arn:aws:s3:::"+photoBucket+"/photo-batches/*"]}),
      ],
    });
  }
  const httpStack = backend.createStack("MercariHttpsRuntime");
  // Job 418 created this RETAIN secret before its IAM update rolled back.
  // Import its exact existing ARN: never replace credentials or create a
  // duplicate secret when retrying the deployment.
  const session = Secret.fromSecretCompleteArn(httpStack, "Session",
    "arn:aws:secretsmanager:us-west-2:203918843421:secret:bello/mercari-web-session-staging-nH5fLy");
  const runtimeRole = Role.fromRoleName(httpStack, "StagingRuntimeRole", "BelloAmplifyStagingComputeRole");
  const slot = backend.data.resources.tables["MercariBridgeHttpShopSendSlot"];
  const attempt = backend.data.resources.tables["MercariBridgeHttpSendAttempt"];
  const link = backend.data.resources.tables["MercariBridgeHttpProductLink"];
  // The existing SSR role is near IAM's total inline-policy size limit.
  // An independently managed, narrowly scoped policy avoids enlarging its
  // inline policies; existing BASE/other integrations are left untouched.
  new ManagedPolicy(httpStack, "RuntimeAccess", {
    roles: [runtimeRole],
    statements: [
      new PolicyStatement({ actions: ["secretsmanager:GetSecretValue", "secretsmanager:PutSecretValue",
        "secretsmanager:UpdateSecretVersionStage"], resources: [session.secretArn] }),
      new PolicyStatement({
        actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem",
          "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"],
        resources: [slot.tableArn, attempt.tableArn, link.tableArn],
      }),
    ],
  });
  saleAutomation.addEnvironment('MERCARI_HTTP_SLOT_TABLE',slot.tableName);
  saleAutomation.addEnvironment('MERCARI_HTTP_ATTEMPT_TABLE',attempt.tableName);
  saleAutomation.addEnvironment('MERCARI_HTTP_LINK_TABLE',link.tableName);
  // Confirmed wholesale quantity jobs use the same exact existing session and tables.
  new ManagedPolicy(httpStack, 'QuantityWorkerAccess', {
    roles: [Role.fromRoleArn(httpStack, 'QuantityWorkerRole', saleAutomation.role!.roleArn)],
    statements: [
      new PolicyStatement({actions:['secretsmanager:GetSecretValue','secretsmanager:PutSecretValue','secretsmanager:UpdateSecretVersionStage'],resources:[session.secretArn]}),
      new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem','dynamodb:ConditionCheckItem'],resources:[slot.tableArn,attempt.tableArn]}),
      new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:UpdateItem'],resources:[link.tableArn]}),
    ],
  });
  backend.addOutput({ custom: { mercariHttps: { region: httpStack.region,
    secretArn: session.secretArn, slotTable: slot.tableName,
    attemptTable: attempt.tableName, linkTable: link.tableName } } });

  // A separate credential boundary for Yahoo's personal-account HTTPS session.
  // Runtime can read only. The explicit local import tool verifies authentication
  // before writing, using the operator's existing AWS credentials.
  const yahooStack = backend.createStack("YahooHttpsRuntime");
  const yahooSession = new Secret(yahooStack, "Session", {
    secretName: "bello/yahoo-web-session-staging",
    description: "BELLO staging Yahoo HTTPS session; never public output",
    secretStringValue: SecretValue.unsafePlainText('{"schemaVersion":1,"state":"UNCONFIGURED"}'),
  });
  yahooSession.applyRemovalPolicy(RemovalPolicy.RETAIN);
  const yahooState = new Table(yahooStack, "OperationState", {
    partitionKey:{name:"pk",type:AttributeType.STRING},billingMode:BillingMode.PAY_PER_REQUEST,
    removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecovery:true,
  });
  new ManagedPolicy(yahooStack, "ReadSession", {
    roles: [Role.fromRoleName(yahooStack, "RuntimeRole", "BelloAmplifyStagingComputeRole")],
    statements: [new PolicyStatement({ actions: ["secretsmanager:GetSecretValue"], resources: [yahooSession.secretArn] }),
      new PolicyStatement({actions:["dynamodb:GetItem","dynamodb:PutItem","dynamodb:UpdateItem","dynamodb:ConditionCheckItem"],resources:[yahooState.tableArn]})],
  });
  saleAutomation.addEnvironment('YAHOO_WEB_STATE_TABLE',yahooState.tableName);
  // BEGIN sale Yahoo state read policy (synth-tested from this exact source).
  // Attach in a separate stack to avoid a back-edge into the worker/data stack.
  // Read-only legacy-state guards do not authorize cancellation or state writes.
  const saleYahooReadStack=backend.createStack('SaleYahooStateRead');
  new Policy(saleYahooReadStack,'WorkerYahooStateRead',{
    roles:[Role.fromRoleArn(saleYahooReadStack,'SaleWorkerRole',saleAutomation.role!.roleArn)],
    statements:[new PolicyStatement({
      actions:['dynamodb:GetItem','dynamodb:ConditionCheckItem'],resources:[yahooState.tableArn],
    }),new PolicyStatement({actions:['dynamodb:UpdateItem'],resources:[yahooState.tableArn],conditions:{'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['ACCOUNT']}}}),new PolicyStatement({actions:['dynamodb:PutItem'],resources:[yahooState.tableArn],conditions:{'ForAllValues:StringLike':{'dynamodb:LeadingKeys':['MARKDOWN_PRICE#*']}}})],
  });
  // END sale Yahoo state read policy.
  backend.addOutput({custom:{yahooHttps:{region:yahooStack.region,secretArn:yahooSession.secretArn,stateTable:yahooState.tableName}}});

  const procurementStack = backend.createStack("ProcurementImport");
  // Fixed diagnostic labels only; no business payloads. The local subscription
  // worker uses its existing AWS profile, never a public polling/claim endpoint.
  const systemErrorsTable = new Table(procurementStack, 'SystemErrors', {
    partitionKey:{name:'pk',type:AttributeType.STRING}, sortKey:{name:'sk',type:AttributeType.STRING},
    billingMode:BillingMode.PAY_PER_REQUEST, encryption:TableEncryption.AWS_MANAGED,
    timeToLiveAttribute:'expiresAt', removalPolicy:RemovalPolicy.RETAIN,
  });
  backend.addOutput({custom:{systemErrors:{tableName:systemErrorsTable.tableName,region:procurementStack.region,
    release:/^[a-f0-9]{7,40}$/.test(process.env.AWS_COMMIT_ID || '') ? process.env.AWS_COMMIT_ID : 'unknown'}}});
  // Attach from a separate stack: procurement already consumes Inventory, so
  // making the data stack depend on this table would create a circular deploy.
  // The exact diagnostic table name is supplied in private AUTOMATION_CONFIG.
  const saleDiagnosticsStack=backend.createStack('SaleDiagnostics');
  new Policy(saleDiagnosticsStack,'WorkerDiagnosticIntake',{roles:[Role.fromRoleArn(saleDiagnosticsStack,'SaleWorkerRole',saleAutomation.role!.roleArn)],statements:[
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:ConditionCheckItem'],resources:[systemErrorsTable.tableArn]}),
  ]});
  const inquiryStack=backend.createStack('InquiryRuntime');
  const inquiryTable=new Table(inquiryStack,'Inbox',{partitionKey:{name:'pk',type:AttributeType.STRING},sortKey:{name:'sk',type:AttributeType.STRING},
    billingMode:BillingMode.PAY_PER_REQUEST,encryption:TableEncryption.AWS_MANAGED,pointInTimeRecovery:true,timeToLiveAttribute:'ttl',removalPolicy:RemovalPolicy.RETAIN});
  const inquiryFailures=new Queue(inquiryStack,'Failed',{retentionPeriod:Duration.days(14),enforceSSL:true});
  inquiryTable.addGlobalSecondaryIndex({indexName:'recent',partitionKey:{name:'kind',type:AttributeType.STRING},sortKey:{name:'lastAt',type:AttributeType.NUMBER}});
  const inquiryQueue=new Queue(inquiryStack,'Jobs',{visibilityTimeout:Duration.seconds(1080),retentionPeriod:Duration.days(14),enforceSSL:true,deadLetterQueue:{queue:inquiryFailures,maxReceiveCount:20}});
  const inquiryWorker=new NodejsFunction(inquiryStack,'Worker',{entry:path.resolve('amplify/functions/inquiry-runtime/handler.ts'),handler:'handler',
    runtime:Runtime.NODEJS_22_X,timeout:Duration.seconds(180),memorySize:1024,logRetention:RetentionDays.ONE_MONTH,
    bundling:{minify:true,sourceMap:false,esbuildArgs:{'--alias:server-only':path.resolve('amplify/functions/inquiry-runtime/server-only.ts'),'--alias:@/lib/amplify/dataClient':path.resolve('amplify/functions/inquiry-runtime/dataClient.ts'),'--alias:@/lib/inquiry/runtime/config':path.resolve('amplify/functions/inquiry-runtime/config.ts'),'--alias:@/lib/inventory/mutationSession':path.resolve('amplify/functions/inquiry-runtime/webBoundary.ts'),'--alias:@/lib/amplify/serverUtils':path.resolve('amplify/functions/inquiry-runtime/webBoundary.ts')}},
    environment:{NODE_ENV:'production',INQUIRY_TABLE:inquiryTable.tableName,QUEUE_URL:inquiryQueue.queueUrl,
      INQUIRY_CUSTOMER_DELIVERY_ENABLED:'false',LINE_OUTBOUND_ENABLED:'false',
      CONVERSATION_TABLE_NAME:backend.data.resources.tables.Conversation.tableName,MESSAGE_TABLE_NAME:backend.data.resources.tables.Message.tableName,
      MESSAGING_ATTACHMENT_BUCKET:backend.storage.resources.bucket.bucketName,
      ...(process.env.AGENTCORE_GATEWAY_URL?{AGENTCORE_GATEWAY_URL:process.env.AGENTCORE_GATEWAY_URL}:{}),
      ...(process.env.AI_BUDGET_CONFIG_JSON?{AI_BUDGET_CONFIG_JSON:process.env.AI_BUDGET_CONFIG_JSON}:{})}});
  inquiryTable.grantReadWriteData(inquiryWorker);
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['dynamodb:GetItem'],resources:[`arn:aws:dynamodb:${inquiryStack.region}:${inquiryStack.account}:table/BelloEconveniWorkflow`],conditions:{'ForAllValues:StringLike':{'dynamodb:LeadingKeys':['ECONVENI#MANUAL_LINK#*']}}}));
  inquiryQueue.grantSendMessages(inquiryWorker);
  for(const name of ['Inventory','InventoryCategory','Category','Location','StatusMaster','UnitMaster','CustomFieldDefinition','InventoryHistory','ChannelListing','BaseProductArchive','KnowledgeDocument','KnowledgeDocumentRevision','ReplyRule','AIReplySettings','ShippingRate','ZaicoSyncJob','ListingDraft'])backend.data.resources.tables[name]?.grantReadData(inquiryWorker);
  for(const name of ['Conversation','Message','ReplyDraft','NotificationDelivery','LineNotifySettings','ExternalResearchCache','AIUsageLog','AIBudgetLedger','AIBudgetReservation','BaseOAuthToken','MercariOrderContext'])backend.data.resources.tables[name]?.grantReadWriteData(inquiryWorker);
  // Amplify's imported tables do not advertise their GSIs to grantReadData.
  // Reading a table and querying its indexes are separate IAM resources.
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['dynamodb:Query'],resources:
    ['Inventory','InventoryCategory','InventoryHistory','ChannelListing','KnowledgeDocument','KnowledgeDocumentRevision','ReplyRule','Conversation','Message','ReplyDraft','NotificationDelivery','AIUsageLog','ListingDraft']
      .map(name=>`${backend.data.resources.tables[name].tableArn}/index/*`)}));
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:['bello/line-channel-secret','bello/line-notify-bot','bello/gmail-oauth','bello/base-app-credentials'].map(name=>`arn:aws:secretsmanager:${inquiryStack.region}:${inquiryStack.account}:secret:${name}-??????`)}));
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['s3:GetObject','s3:PutObject','s3:DeleteObject','s3:DeleteObjectVersion'],resources:[backend.storage.resources.bucket.arnForObjects('messaging/attachments/*')]}));
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['s3:ListBucketVersions'],resources:[backend.storage.resources.bucket.bucketArn],conditions:{StringLike:{'s3:prefix':['messaging/attachments/*']}}}));
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['bedrock:InvokeModel'],resources:[`arn:aws:bedrock:${inquiryStack.region}:${inquiryStack.account}:inference-profile/us.amazon.nova-pro-v1:0`,...['us-west-2','us-east-1','us-east-2'].map(region=>`arn:aws:bedrock:${region}::foundation-model/amazon.nova-pro-v1:0`)]}));
  const inquiryGateway=process.env.AGENTCORE_GATEWAY_URL?.match(/^https:\/\/([a-z0-9-]+)\.gateway\.bedrock-agentcore\.([a-z0-9-]+)\.amazonaws\.com/);
  if(inquiryGateway)inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['bedrock-agentcore:InvokeGateway'],resources:[`arn:aws:bedrock-agentcore:${inquiryGateway[2]}:${inquiryStack.account}:gateway/${inquiryGateway[1]}`]}));
  if(process.env.OFFICE_DEVICES==='1')inquiryWorker.addEnvironment('OFFICE_DEVICES','1');
  inquiryWorker.addEnvironment('USER_POOL_ID',backend.auth.resources.userPool.userPoolId);
  inquiryWorker.addEnvironment('INVENTORY_TABLE_NAME',backend.data.resources.tables.Inventory.tableName);
  inquiryWorker.addEnvironment('OFFICE_AI_ENABLED',process.env.OFFICE_AI_ENABLED==='true'?'true':'false');
  inquiryWorker.addToRolePolicy(new PolicyStatement({actions:['cognito-idp:AdminGetUser','cognito-idp:AdminListGroupsForUser'],resources:[backend.auth.resources.userPool.userPoolArn]}));
  new Rule(inquiryStack,'OfficeRecovery',{schedule:Schedule.rate(Duration.minutes(1)),targets:[new LambdaFunction(inquiryWorker,{event:RuleTargetInput.fromObject({action:'OFFICE_RECOVER'}),retryAttempts:0})]});
  new Rule(inquiryStack,'MailPoll',{enabled:false,schedule:Schedule.rate(Duration.minutes(1)),targets:[new LambdaFunction(inquiryWorker,{event:RuleTargetInput.fromObject({action:'POLL'}),retryAttempts:1})]});
  new Alarm(inquiryStack,'FailedJobs',{metric:inquiryFailures.metricApproximateNumberOfMessagesVisible({period:Duration.minutes(5)}),threshold:1,evaluationPeriods:1,treatMissingData:TreatMissingData.NOT_BREACHING});
  inquiryWorker.addEventSource(new SqsEventSource(inquiryQueue,{batchSize:1,reportBatchItemFailures:true,maxConcurrency:2}));
  const inquiryRole=Role.fromRoleName(inquiryStack,'WebRole','BelloAmplifyStagingComputeRole');
  const inquiryAccess=new Policy(inquiryStack,'WebAccess',{statements:[
    ...(process.env.OFFICE_DEVICES==='1'?[new PolicyStatement({actions:['cognito-idp:AdminGetUser','cognito-idp:AdminListGroupsForUser'],resources:[backend.auth.resources.userPool.userPoolArn]})]:[]),
    new PolicyStatement({actions:['dynamodb:BatchGetItem'],resources:[backend.data.resources.tables.Conversation.tableArn]}),
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem','dynamodb:Query','dynamodb:ConditionCheckItem'],resources:[inquiryTable.tableArn,inquiryTable.tableArn+'/index/recent']}),
    new PolicyStatement({actions:['sqs:SendMessage'],resources:[inquiryQueue.queueArn]}),
  ]});
  inquiryRole.attachInlinePolicy(inquiryAccess);
  backend.addOutput({custom:{inquiryRuntime:{region:inquiryStack.region,table:inquiryTable.tableName,queueUrl:inquiryQueue.queueUrl}}});
  const restageSecret = Secret.fromSecretNameV2(procurementStack, "RestageCredentials", "bello/restage-readonly-credentials");
  const procurementTable = new Table(procurementStack, "Imports", {
    partitionKey:{name:"pk",type:AttributeType.STRING},sortKey:{name:"sk",type:AttributeType.STRING},
    billingMode:BillingMode.PAY_PER_REQUEST,removalPolicy:RemovalPolicy.RETAIN,pointInTimeRecovery:true,timeToLiveAttribute:"ttl",stream:StreamViewType.NEW_AND_OLD_IMAGES,
  });
  new ManagedPolicy(procurementStack,"RuntimeAccess",{
    roles:[Role.fromRoleName(procurementStack,"RuntimeRole","BelloAmplifyStagingComputeRole")],
    statements:[new PolicyStatement({actions:["secretsmanager:GetSecretValue"],resources:[`${restageSecret.secretArn}-??????`,`arn:aws:secretsmanager:${procurementStack.region}:${procurementStack.account}:secret:bello/trefac-readonly-credentials-??????`]}),
      new PolicyStatement({actions:["dynamodb:GetItem","dynamodb:PutItem","dynamodb:UpdateItem","dynamodb:DeleteItem","dynamodb:Query"],resources:[procurementTable.tableArn]}),
      new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem'],resources:[systemErrorsTable.tableArn]})],
  });
  backend.addOutput({custom:{procurement:{region:procurementStack.region,secretArn:restageSecret.secretArn,tableName:procurementTable.tableName}}});
  // Source extraction is driven by completed imports / explicit requests. It
  // applies verified supplier fields only; staff edits and stock quantities stay protected.
  const extractionFailures=new Queue(procurementStack,'ExtractionFailures',{retentionPeriod:Duration.days(14),enforceSSL:true});
  const extractionWorker=new NodejsFunction(procurementStack,'ExtractionWorker',{
    entry:path.resolve('amplify/functions/procurement-extraction/handler.ts'),handler:'handler',runtime:Runtime.NODEJS_22_X,
    // Keep the account's shared execution pool available to existing functions.
    // The stream runs one record per shard; job leases prevent duplicate OCR.
    timeout:Duration.seconds(300),memorySize:1536,
    bundling:{minify:true,externalModules:['sharp'],sourceMap:false},
    layers:[LayerVersion.fromLayerVersionArn(procurementStack,'ExtractionSharp',`arn:aws:lambda:${procurementStack.region}:${procurementStack.account}:layer:bello-sharp-linux-x64:1`)],
    logRetention:RetentionDays.ONE_MONTH,
    environment:{IMPORT_TABLE:procurementTable.tableName,SOURCE_BUCKET:backend.storage.resources.bucket.bucketName,INVENTORY_TABLE:backend.data.resources.tables.Inventory.tableName,HISTORY_TABLE:backend.data.resources.tables.InventoryHistory.tableName,RESTAGE_SECRET:restageSecret.secretArn},
  });
  procurementTable.grantReadWriteData(extractionWorker);
  backend.data.resources.tables.Inventory.grantReadWriteData(extractionWorker);
  backend.data.resources.tables.InventoryHistory.grantReadWriteData(extractionWorker);
  grantInventoryHistoryReferences(extractionWorker);
  extractionWorker.addEnvironment('RESTAGE_AUTO_APPLY','1');
  backend.storage.resources.bucket.grantReadWrite(extractionWorker,'procurement-sources/*');
  extractionWorker.addToRolePolicy(new PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[`${restageSecret.secretArn}-??????`]}));
  extractionWorker.addToRolePolicy(new PolicyStatement({actions:['textract:AnalyzeDocument'],resources:['*']}));
  extractionWorker.addToRolePolicy(new PolicyStatement({actions:['bedrock:InvokeModel'],resources:[
    ...['moonshotai.kimi-k3.1','moonshotai.kimi-k3'].flatMap(model=>[
      `arn:aws:bedrock:${procurementStack.region}:${procurementStack.account}:inference-profile/us.${model}`,
      ...['us-west-2','us-east-1','us-east-2'].map(region=>`arn:aws:bedrock:${region}::foundation-model/${model}`),
    ]),
  ]}));
  // LATEST can skip requests while a new mapping starts polling. Replay the
  // retained stream instead; exact job revisions make repeated delivery safe.
  extractionWorker.addEventSource(new DynamoEventSource(procurementTable,{startingPosition:StartingPosition.TRIM_HORIZON,batchSize:1,retryAttempts:4,maxRecordAge:Duration.hours(24),onFailure:new SqsDlq(extractionFailures),filters:[
    FilterCriteria.filter({eventName:['INSERT','MODIFY'],dynamodb:{NewImage:{status:{S:['REGISTERED']}}}}),
    FilterCriteria.filter({eventName:['INSERT','MODIFY'],dynamodb:{NewImage:{pk:{S:[{prefix:'EXTRACTION#'}]},sk:{S:['CURRENT']},state:{S:['QUEUED']}}}}),
  ]}));
  const extractionRuntime=Role.fromRoleName(procurementStack,'ExtractionWebRole','BelloAmplifyStagingComputeRole');
  new ManagedPolicy(procurementStack,'ExtractionWebAccess',{roles:[extractionRuntime],statements:[
    new PolicyStatement({actions:['dynamodb:Query'],resources:[procurementTable.tableArn]}),
    new PolicyStatement({actions:['dynamodb:BatchGetItem'],resources:[procurementTable.tableArn,backend.data.resources.tables.Inventory.tableArn]}),
    new PolicyStatement({actions:['s3:GetObject','s3:PutObject'],resources:[backend.storage.resources.bucket.arnForObjects('procurement-sources/*')]}),
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:ConditionCheckItem'],resources:[procurementTable.tableArn,backend.data.resources.tables.Inventory.tableArn,backend.data.resources.tables.InventoryHistory.tableArn]}),
  ]});
  backend.addOutput({custom:{supplierExtraction:{region:procurementStack.region,table:procurementTable.tableName,bucket:backend.storage.resources.bucket.bucketName,inventoryTable:backend.data.resources.tables.Inventory.tableName,historyTable:backend.data.resources.tables.InventoryHistory.tableName,mode:'RESTAGE_VERIFIED_AUTO'}}});
}

// SKU counter table for amplify/functions/generate-sku. This is
// deliberately a plain CDK-provisioned table, not an `a.model()` in
// data/resource.ts: it holds one internal counter row, is never queried
// or mutated by the frontend directly, and has no reason to be exposed
// through the GraphQL API at all — only generateSku's Lambda ever touches
// it (see the grantReadWriteData scoping below, which is IAM-enforced,
// not just "nothing calls it").
const skuCounterStack = backend.createStack("SkuCounterStack");
const skuCounterTable = new Table(skuCounterStack, "SkuCounterTable", {
  partitionKey: { name: "id", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  // RETAIN, matching Amplify's own model tables: losing this table would
  // reset the counter to zero and start re-issuing already-used SKUs,
  // which is exactly what spec §6 ("一度発行したSKUは原則再利用しない")
  // rules out. A table this small existing after a future stack teardown
  // is a deliberately safe default, not an oversight.
  removalPolicy: RemovalPolicy.RETAIN,
});
skuCounterTable.grantReadWriteData(backend.generateSku.resources.lambda);
backend.generateSku.addEnvironment("SKU_COUNTER_TABLE_NAME", skuCounterTable.tableName);

// ZAICO API TOKENの保存先(夜間開発指示書 §14、lib/zaico/secretStore.ts
// が実際の読み書きを行う)。名前はsecretStore.tsのSECRET_NAMEと一致さ
// せる必要がある。
//
// ── 訂正(staging backend deploy失敗の根本修正) ─────────────────────
// 以前のこのファイルは`new Secret(...)`でこの名前のSecretをCloudForma
// tionが所有する新規resourceとして定義していた。これはproduction App
// (d1uy61lbnqm8ae、main)が最初にこのbackendをデプロイした時点で実際に
// AWSアカウント上へ作成済みであり、それ以降 bello/zaico-api-token は
// 既存の外部リソースとして扱うべきものになっていた。
//
// ところが同じ`amplify/backend.ts`は全ブランチの`ampx pipeline-deploy`
// が共有しており、新しく作成した専用staging App(d4hkkg7dty2du、
// claude/inventory-management-system-5vbvc7)がbackendを初回デプロイし
// た際にも同じ`new Secret(...)`定義が評価され、CloudFormationが同名の
// Secretを新規CREATEしようとして以下で失敗した(実ログで確認済み):
//   AWS::SecretsManager::Secret ZaicoTokenSecretStack/ZaicoApiTokenSecret
//   CREATE_FAILED - "The operation failed because the secret
//   bello/zaico-api-token already exists." (HandlerErrorCode: AlreadyExists)
// この失敗によりstaging backendのCloudFormationデプロイ全体がrollback
// し、Cognito/DynamoDB等の後続resourceもCREATE_FAILED(Resource creation
// cancelled)になっていた — これらは全てこのSecret作成失敗の二次的な
// 結果であり、Cognito/DynamoDB/IAM Trust Policy/WEB_COMPUTE設定自体には
// 問題がなかった。
//
// 修正: このSecretはどの環境(production/staging問わず)でもCDKが新規
// 作成するリソースとして扱わない。`Secret.fromSecretNameV2()`で「この
// 名前を持つ、このstackと同じアカウント/リージョンに既に存在するSecret
// への参照」としてimportする — これによりCloudFormation
// templateにはこのSecretに対応する`AWS::SecretsManager::Secret`
// resourceが一切生成されなくなる(importは合成時の参照であり、実体を
// 持つCFN resourceを生成しない)。Secretの物理的な作成・削除・rename
// はこのCDK定義の管轄外になる — 既存のSecret値(ADMINが設定画面から
// 保存したTOKENを含む)には一切触れない。
//
// これに伴い、以前ここにあった初期値設定(`secretStringValue`で
// `{"configured":false}`を書き込む処理)と`RemovalPolicy.RETAIN`は削除
// した — どちらも「CDKがこのリソースを所有して作成する」場合にのみ意味
// を持つ設定で、importされた既存リソースには適用できない(そもそも
// import時点でSecretは既に存在し、何らかの値を持っている)。
//
// 「Secret resourceを作る」ことと「Secret値を読み書きする」ことの責務
// は完全に分離されている: 前者はAWSアカウント側で既に完了済みの外部事
// 実として扱い、後者(GetSecretValue/PutSecretValue)はlib/zaico/
// secretStore.tsが引き続き担う。CreateSecretが本当に必要かは別途再評
// 価が必要(secretStore.tsのupsertフォールバックコメント参照) — 通常
// 運用ではこのSecretは既にAWS側に存在するため、実行時にCreateSecretの
// パスが呼ばれることは無い。
//
// 重要な制約(変更なし): このSecretへの読み書き権限を、Next.jsのSSR
// コード(lib/zaico/client.ts / app/actions/zaicoSecret.ts)が実際に実
// 行されるAmplify Hostingのコンピュート実行ロールへ、この
// `defineBackend()`からは付与できない — ここで管理しているのは
// Auth/Data/Storage/generateSkuの各Amplifyリソースのみで、Next.js SSR
// を動かすコンピュート(Amplify Hostingの管理下)のIAMロールはこの一覧
// に含まれない。そのため、以下をAmplify Console側でADMINが手動設定する
// 必要がある(完了報告のBLOCKED_BY_USER参照):
//   1. Amplify Console → 該当アプリ → 「App settings」→「IAM roles」
//      (または「Access to AWS resources」)で、SSRコンピュートに割り
//      当てられている実行ロールに、このSecretのARN(バージョン管理用の
//      ランダムsuffixを含む "bello/zaico-api-token-??????" までを対象
//      とする)に対して secretsmanager:GetSecretValue・PutSecretValue
//      を許可するインラインポリシーを追加する(CreateSecret/DeleteSecret
//      はruntimeへ付与しない — Secretは既存の外部リソースであり、
//      runtime側が新規作成・削除する必要は無い)。
//   2. その許可が済むまでは、lib/zaico/client.tsのgetZaicoApiToken()
//      が自動的に既存の環境変数ZAICO_API_TOKENへフォールバックする
//      ため、システムは今まで通り動作し続ける(退行なし)。
export const zaicoTokenSecret = Secret.fromSecretNameV2(backend.stack, "ZaicoApiTokenSecret", "bello/zaico-api-token");

// Mercari Shops Personal API Access Token(BELLO統合改修 master指示書
// Phase D、lib/listing/mercari/secretStore.tsが実際の読み書きを行う)。
//
// ZAICOのSecretと違い、こちらはこのアプリがAWSアカウント上に存在させる
// 初めての実体 — production/staging問わず、`bello/mercari-access-token`
// という名前のSecretはまだAWS側に存在しない。そのためZAICOのような
// `Secret.fromSecretNameV2()`(既存の外部リソースへの参照 — CFN resource
// を一切生成しない)ではなく、CDKが実際に所有・作成する
// `new Secret(...)`を使う。これはZAICOのSecretが元々そう定義されていて、
// production初回デプロイ後の別App(staging)向け再デプロイで
// "AlreadyExists"衝突を起こした、その同じ形そのものだが — Mercariの
// SecretはどのApp/環境向けにも初回デプロイであり、事前にAWS側へ存在
// する実体がまだ無いため、この状況では発生し得ない(ZAICOの障害は
// 「CDK管理外で既に存在するリソースをCDKが新規作成しようとした」ことが
// 原因であり、「CDKでリソースを新規作成すること自体」が問題だったわけ
// ではない — zaicoTokenSecretの上のコメント参照)。
//
// RemovalPolicy.RETAIN: このSecret(ADMINが設定画面から保存した実際の
// Personal API Access Tokenを含む)は、スタックの削除・再作成があっても
// 誤って失われてはならない — zaicoTokenSecret運用開始前のSecretが本来
// 持つべきだった性質と同じ。
// ── 実測に基づく補足(2026-08-30、staging build job#64以降) ──────────
// 上の「どのApp/環境向けにも初回デプロイなので衝突は発生し得ない」と
// いう前提は、bello/mercari-access-tokenについては今も成立している
// **が、それはこのSecretを最初に作成したのがstaging App
// (d4hkkg7dty2du)側だったからに過ぎない**:
//   aws secretsmanager list-secrets の実データ
//     bello/mercari-access-token  created 2026-08-29T22:51 JST
//     owning stack: amplify-d4hkkg7dty2du-...-MercariApiTokenSecretStack...
// つまりstaging Appにとっては自分が所有するリソースのUPDATEなので正常
// に通るが、**同じbranchが自動ビルドで繋がっているもう一方のApp
// (d1uy61lbnqm8ae)にとっては「CDK管理外で既に存在するSecretを新規作成
// しようとする」状態**であり、そちらのビルドは
//   CREATE_FAILED ... "the secret bello/mercari-access-token already
//   exists." (HandlerErrorCode: AlreadyExists)
// で失敗し続けている(job#69のログで確認済み — 当該branchの全50 job
// が失敗、成功は一度も無い)。
//
// これをzaicoTokenSecret/lineChannelSecretと同じ`fromSecretNameV2()`
// importへ揃えれば構造的には最も一貫するが、その変更はもう一方のApp
// のバックエンドデプロイを実際に成功させてしまう。d1uy61lbnqm8aeへの
// 変更は現在の作業方針で明示的に禁止されているため、この判断は意図的に
// 保留してある——「気づいていない」のではなく「意図的に触っていない」。
// 解禁の判断が出た時点で、このブロックもfromSecretNameV2()へ揃えること。
const mercariTokenSecretStack = backend.createStack("MercariApiTokenSecretStack");
export const mercariTokenSecret = new Secret(mercariTokenSecretStack, "MercariApiTokenSecret", {
  secretName: "bello/mercari-access-token",
  description: "BELLO在庫管理システム — Mercari Shops Personal API Access Token(EC出品機能専用)。設定画面(ADMIN限定)から読み書きする。",
  secretStringValue: SecretValue.unsafePlainText(JSON.stringify({ configured: false })),
  removalPolicy: RemovalPolicy.RETAIN,
});

// 重要な制約(ZAICOと全く同じ理由 — 上のzaicoTokenSecretコメント参照):
// このSecretへの読み書き権限を、Next.jsのSSRコード
// (lib/listing/mercari/secretStore.ts)が実際に実行されるAmplify
// HostingのSSRコンピュート実行ロールへ、この`defineBackend()`からは
// 付与できない。以下をAmplify Console側でADMINが手動設定する必要が
// ある(完了報告のBLOCKED_BY_USER参照):
//   1. Amplify Console → 該当アプリ → 「App settings」→「IAM roles」
//      で、SSRコンピュート実行ロールに、このSecretのARN
//      ("bello/mercari-access-token-??????")に対して
//      secretsmanager:GetSecretValue・PutSecretValueを許可する
//      インラインポリシーを追加する。
//   2. その許可が済むまでは、lib/listing/mercari/tokenAccess.tsの
//      getMercariAccessToken()が自動的に環境変数
//      MERCARI_ACCESS_TOKENへフォールバックする(退行なし)。
//   3. ZAICOと異なりこのSecretはCDKが所有しているため、
//      `ampx pipeline-deploy`が実際にAWSへ接続してデプロイできる状態
//      になれば、上記1のIAM権限設定を除き、Secret自体の作成は自動的に
//      行われる(手動でのCreateSecretは不要)。

// BELLO統合業務OS指示書(2026-08-30) §51-52: LINE公式アカウントの
// Channel Secret(Webhook署名検証用)+ Channel Access Token(Reply/Push
// 送信用)。lib/messaging/lineSecretStore.tsが実際の読み書きを行う。
//
// ── 訂正(staging build job#64の実測結果に基づく) ───────────────────
// このSecretは当初、上のmercariTokenSecretと同じ`new Secret(...)`
// (CDKが所有・作成するリソース)として定義されていた。その前提は
// 「`bello/line-channel-secret`という名前のSecretはまだAWS側に存在
// しない」だったが、これは実測の結果**誤りだった**:
//
//   aws secretsmanager list-secrets の実データ
//     bello/line-channel-secret  created 2026-08-30T11:36 JST
//     owning stack: amplify-d1uy61lbnqm8ae-...-LineChannelSecretStack...
//
// つまりこのSecretは、同じbranchへ自動ビルドが繋がっているもう一方の
// App(d1uy61lbnqm8ae)側のデプロイによって、既にAWSアカウント上へ実体
// として作成済みだった。そのため専用staging App(d4hkkg7dty2du)の
// backendデプロイでは、zaicoTokenSecretが辿ったのと全く同じ経路で
// CloudFormationが失敗していた(job#64のビルドログで確認済み):
//   AWS::SecretsManager::Secret LineChannelSecretStack/LineChannelSecret
//   CREATE_FAILED - "The operation failed because the secret
//   bello/line-channel-secret already exists." (HandlerErrorCode:
//   AlreadyExists)
// この1件の失敗でstaging backend全体がrollbackし、storage/functionの
// 各nested stackもUPDATE_FAILED(Resource update cancelled)になっていた
// — これらは全てこのSecret作成失敗の二次的な結果である。
//
// 修正: zaicoTokenSecretと同一の扱いにする。`Secret.fromSecretNameV2()`
// で「この名前を持つ、同じアカウント/リージョンに既に存在するSecretへの
// 参照」としてimportする — CloudFormation templateにこのSecretに対応
// する`AWS::SecretsManager::Secret`リソースは一切生成されなくなり、
// Secretの物理的な作成・削除はこのCDK定義の管轄外になる。ADMINが設定
// 画面から保存した実際のChannel Secret/Access Token値には一切触れない。
//
// 併せて`backend.createStack("LineChannelSecretStack")`も削除した —
// importは実体を持つCFNリソースを生成しないため、そのためだけの専用
// nested stackは空になり存在意義が無い(zaicoTokenSecretが
// `backend.stack`へ直接importしているのと同じ形に揃える)。
// 既にこのnested stackを持っているApp側では、次回デプロイでこの空
// スタックが削除されるが、削除前のテンプレートでSecretへ
// `RemovalPolicy.RETAIN`が設定されていたため、Secretの実体はCFNの
// 管理から外れる(orphan)だけで削除されない — zaicoTokenSecretを
// importへ移行した際(commit 61f8ec2)と同じ挙動。
//
// IAM権限に関する制約はmercariTokenSecret/zaicoTokenSecretと同じ
// (SSRコンピュート実行ロールへの付与はAmplify Console側でADMINが手動
// 設定する必要がある — 上のコメント参照)。
export const lineChannelSecret = Secret.fromSecretNameV2(backend.stack, "LineChannelSecret", "bello/line-channel-secret");

// ─────────────────────────────────────────────────────────────────────
// BELLO統合業務OS §9(PC不在中・完全自律継続実装指示): Pricing Rule
// Engineの完全無人スケジュール実行(EventBridge Scheduler→Lambda)。
// amplify/functions/pricing-scheduler/resource.tsのファイル冒頭コメ
// ント参照 — defineFunctionの`schedule`オプションが実際のEventBridge
// Scheduler配線を行う(ここでの手動CDK配線は不要)。ここで行うのは:
//   1. PriceExecutionLogテーブル(生CDK、GSI無し — skuCounterTableと
//      全く同じ理由・同じパターン)の新設。
//   2. 各テーブルへの最小権限IAM付与(read-only/read-writeを明確に
//      区別 — handler.tsのコメント参照)。
// ─────────────────────────────────────────────────────────────────────
const priceExecutionLogStack = backend.createStack("PriceExecutionLogStack");
const priceExecutionLogTable = new Table(priceExecutionLogStack, "PriceExecutionLogTable", {
  partitionKey: { name: "id", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  removalPolicy: RemovalPolicy.RETAIN, // 監査ログのため、スタック再作成時にも失われてはならない(skuCounterTableと同じ判断)。
});
priceExecutionLogTable.grantReadWriteData(backend.pricingScheduler.resources.lambda);
backend.pricingScheduler.addEnvironment("PRICE_EXECUTION_LOG_TABLE_NAME", priceExecutionLogTable.tableName);

// Amplify Data管理下のテーブルへは、AppSync/GraphQL/Cognitoセッション
// を一切経由せず、IAM(生DynamoDB API)から直接アクセスする —
// backend.data.resources.tablesの型はAmplifyGraphqlApiResources.tables:
// Record<string, ITable>として実在を確認済み(node_modules内で再確認、
// lib/inventory/zaicoSyncPorts.tsが以前確認していたのと同じAPI)。
//
// 権限の考え方(handler.tsの実装と対になる境界):
//   - ChannelListing: read(Scanで対象抽出)+ write(価格関連フィールド
//     のみに限定したUpdateItem — GSIキー属性(id/inventoryId/
//     listingDraftId)には触れないことをhandler.ts側のコードで強制)。
//   - PricingRule: read-onlyのみ(ルール自体はこのLambdaから変更しない)。
//   - BaseOAuthToken: read-onlyのみ(トークンのリフレッシュはこの
//     Lambdaでは行わない — resource.tsのファイル冒頭コメント参照)。
const channelListingTable = backend.data.resources.tables["ChannelListing"];
const pricingRuleTable = backend.data.resources.tables["PricingRule"];
const baseOAuthTokenTable = backend.data.resources.tables["BaseOAuthToken"];

channelListingTable.grantReadWriteData(backend.pricingScheduler.resources.lambda);
pricingRuleTable.grantReadData(backend.pricingScheduler.resources.lambda);
baseOAuthTokenTable.grantReadData(backend.pricingScheduler.resources.lambda);

backend.pricingScheduler.addEnvironment("CHANNEL_LISTING_TABLE_NAME", channelListingTable.tableName);
backend.pricingScheduler.addEnvironment("PRICING_RULE_TABLE_NAME", pricingRuleTable.tableName);
backend.pricingScheduler.addEnvironment("BASE_OAUTH_TOKEN_TABLE_NAME", baseOAuthTokenTable.tableName);

// ─────────────────────────────────────────────────────────────────────
// BELLO画像自動加工システム(2026-08-30指示書)§14: ProcessingJobキュー
// を処理する完全無人Lambda(amplify/functions/image-processing-worker/
// resource.tsのコメント参照)。pricing-schedulerと同じIAM直接付与
// パターン + S3(backend.storage.resources.bucket、@aws-amplify/
// backend-storageのIBucket型で実在確認済み)への読み書きを追加する。
//
// 権限の考え方:
//   - ProcessingJob: read(Scanで対象抽出)+ write(status/attemptCount/
//     errorMessage等の限定フィールドのみへのUpdateItem。GSIを持たない
//     テーブルなのでUpdateItem自体に構造的なGSI破壊リスクが無い)。
//   - ImageProcessingVersion: write(新規行の作成、旧activeの降格)。
//     GSI(secondaryIndexes(imageStorageKey))を持つが、このLambdaが
//     書くのはid指定のUpdateItem(active/statusのみ)か新規PutItemの
//     どちらかで、GSIキー属性(imageStorageKey)自体を書き換える
//     UpdateItemは一切行わない——pricing-schedulerで確立した安全原則
//     と同じ。
//   - PhotoProfile: read-onlyのみ(ACTIVE Profileのversion/調整値を
//     参照するだけ、更新はUIから行う)。
//   - Inventory: read-onlyのみ(画像のclassification/isPrimaryを読む
//     だけ——処理結果はInventory.imagesへは一切書き込まない、上記
//     InventoryImage customTypeコメントの設計判断)。
//   - S3(inventory/*プレフィックス): オリジナルのread + 派生画像の
//     write。バケット全体ではなくprefixスコープのIAM policyにする
//     (amplify/storage/resource.tsの既存のinventory/*境界を尊重)。
const processingJobTable = backend.data.resources.tables["ProcessingJob"];
const imageProcessingVersionTable = backend.data.resources.tables["ImageProcessingVersion"];
const photoProfileTable = backend.data.resources.tables["PhotoProfile"];
const inventoryTable = backend.data.resources.tables["Inventory"];
// Dedicated small projection: DynamoDB maintains it for every existing/new row,
// including deletions and provider imports. No custom replication worker.
// Amplify Gen2 owns this table via Custom::AmplifyDynamoDBTable, not CfnTable.
// Use its existing indexed overrides (the same shape used by Amplify's table
// wrapper), and append only: preserve the table and every existing index.
const inventoryResources = inventoryTable.node.scope!.node.findAll().filter((node): node is CfnResource => node instanceof CfnResource && node.cfnResourceType === 'Custom::AmplifyDynamoDBTable');
if (inventoryResources.length !== 1) throw new Error('Inventory table resource must be unambiguous');
const inventoryResource = inventoryResources[0];
// Inventory edits/deletes need recoverable source data, not just history rows.
// Keep the existing table and indexes; enable DynamoDB's bounded recovery log.
inventoryResource.addPropertyOverride('pointInTimeRecoverySpecification', {pointInTimeRecoveryEnabled:true});
const existingIndexes = (inventoryResource as unknown as {rawOverrides?: {Properties?: {globalSecondaryIndexes?: Record<string, {indexName: string}>}}}).rawOverrides?.Properties?.globalSecondaryIndexes;
if (!existingIndexes || Object.keys(existingIndexes).length !== 6) throw new Error('Review Inventory index layout before changing compact search');
inventoryResource.addPropertyOverride('globalSecondaryIndexes.6', {
  indexName: COMPACT_SEARCH_INDEX,
  keySchema: [{attributeName: 'id', keyType: 'HASH'}],
  projection: {projectionType: 'INCLUDE', nonKeyAttributes: COMPACT_SEARCH_FIELDS.filter(field => field !== 'id')},
});
if (process.env.AWS_APP_ID === 'd4hkkg7dty2du' && process.env.AWS_BRANCH === 'claude/inventory-management-system-5vbvc7') {
  new ManagedPolicy(inventoryTable, 'CompactSearchRead', {
    roles: [Role.fromRoleName(inventoryTable, 'CompactSearchWebRuntime', 'BelloAmplifyStagingComputeRole')],
    statements: [
      new PolicyStatement({actions: ['dynamodb:Scan'], resources: [inventoryTable.tableArn + '/index/' + COMPACT_SEARCH_INDEX]}),
      // EC overview reads only explicitly linked stock IDs, in one batch instead of per-row requests.
      new PolicyStatement({actions: ['dynamodb:BatchGetItem'], resources: [inventoryTable.tableArn]}),
      new PolicyStatement({actions: ['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:BatchWriteItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem','dynamodb:Query','dynamodb:ConditionCheckItem'], resources: [inventoryEditsTable.tableArn]}),
      new PolicyStatement({actions: ['dynamodb:Query'], resources: [inventoryEditsTable.tableArn + '/index/ByKind']}),
      new PolicyStatement({actions: ['sqs:SendMessage'], resources: [inventoryEditsQueue.queueArn]}),
    ],
  });
}

processingJobTable.grantReadWriteData(backend.imageProcessingWorker.resources.lambda);
imageProcessingVersionTable.grantReadWriteData(backend.imageProcessingWorker.resources.lambda);
photoProfileTable.grantReadData(backend.imageProcessingWorker.resources.lambda);
inventoryTable.grantReadData(backend.imageProcessingWorker.resources.lambda);
backend.storage.resources.bucket.grantRead(backend.imageProcessingWorker.resources.lambda, "inventory/*");
backend.storage.resources.bucket.grantPut(backend.imageProcessingWorker.resources.lambda, "inventory/processed/*");
backend.storage.resources.bucket.grantPut(backend.imageProcessingWorker.resources.lambda, "inventory/thumbnails/*");

backend.imageProcessingWorker.addEnvironment("PROCESSING_JOB_TABLE_NAME", processingJobTable.tableName);
backend.imageProcessingWorker.addEnvironment("IMAGE_PROCESSING_VERSION_TABLE_NAME", imageProcessingVersionTable.tableName);
backend.imageProcessingWorker.addEnvironment("PHOTO_PROFILE_TABLE_NAME", photoProfileTable.tableName);
backend.imageProcessingWorker.addEnvironment("INVENTORY_TABLE_NAME", inventoryTable.tableName);
backend.imageProcessingWorker.addEnvironment("STORAGE_BUCKET_NAME", backend.storage.resources.bucket.bucketName);

// ─────────────────────────────────────────────────────────────────────
// AI Vision(2026-08-31 AI Vision統合仕様書 §33): 難例だけの意味解析
// フォールバックとして image-processing-worker から Amazon Bedrock を
// 呼べるようにする。
//
// ## なぜ Amazon Nova で、Anthropic Claude ではないのか
//
// 実測した結果、このアカウントで Anthropic モデルを呼ぶとモデルを問わず
// `404 Model use case details have not been submitted for this account.`
// になる(利用者本人によるフォーム提出が要る)。一方 Nova は申請なしで
// そのまま応答した。us-west-2 には Anthropic 以外に画像入力対応モデルが
// 27件あり、必要なのは「商品はここ / これは撮影機材」という座標と分類
// だけなので Nova Lite で足りる。実機で丸テーブルを confidence 0.95 で
// 判定し、右端の撮影機材も検出できている。利用者の AWS 操作を1つも
// 増やさない(§8 の優先順位)。
//
// ## クロスリージョン推論プロファイルに必要な権限
//
// 既定のモデルIDは `us.` 接頭辞つきの**推論プロファイル**である。
// プロファイル自身の ARN に加えて、**そのプロファイルがルーティングし得る
// 全リージョンの基盤モデル ARN** を許可しないと AccessDeniedException に
// なる(プロファイル ARN だけでは足りない)。ルーティング先は
// `aws bedrock get-inference-profile` で実測して列挙している。
//
// 基盤モデル ARN にアカウントIDが入らないのは仕様(AWS 所有のリソース)。
const VISION_MODEL = "amazon.nova-lite-v1:0";
const VISION_PROFILE = "us.amazon.nova-lite-v1:0";
/** 推論プロファイルのルーティング先。get-inference-profileの実測値。 */
const VISION_MODEL_REGIONS = ["us-east-1", "us-east-2", "us-west-2"];

backend.imageProcessingWorker.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["bedrock:InvokeModel"],
    resources: [
      // 推論プロファイル本体(呼び出し先として指定するID)
      `arn:aws:bedrock:${backend.stack.region}:${backend.stack.account}:inference-profile/${VISION_PROFILE}`,
      // プロファイルがルーティングし得る各リージョンの基盤モデル
      ...VISION_MODEL_REGIONS.map((r) => `arn:aws:bedrock:${r}::foundation-model/${VISION_MODEL}`),
    ],
  }),
);

// 既定では無効。AIを足すこと自体は品質改善ではないため(§56)、明示的に
// 有効化したときだけ使う。予算はLambdaのtimeout(300秒)を守るための上限で、
// 使い切ったら静かにローカル解析へ戻る(BudgetedVisionAnalyzer参照)。
backend.imageProcessingWorker.addEnvironment("BELLO_VISION_ENABLED", "true");
backend.imageProcessingWorker.addEnvironment("BELLO_VISION_MODEL_ID", VISION_PROFILE);
backend.imageProcessingWorker.addEnvironment("BELLO_VISION_REGION", backend.stack.region);
backend.imageProcessingWorker.addEnvironment("BELLO_VISION_MAX_CALLS_PER_RUN", "3");
backend.imageProcessingWorker.addEnvironment("BELLO_VISION_MAX_MS_PER_RUN", "90000");


// ─────────────────────────────────────────────────────────────────────
// BELLO統合業務OS 第五ラウンド §4(P0-A): ZAICO同期の完全無人化。
// amplify/functions/zaico-sync-worker/resource.tsのコメント参照 —
// pricing-scheduler/image-processing-workerと同じ
// `backend.data.resources.tables[...].grantReadWriteData(fn)`パターン
// をInventory本体へ初めて適用する(このラウンドでsynth生成の実
// CloudFormationからGSI安全性を確認して初めて可能になった)。
//
// 権限の考え方:
//   - Inventory: read+write(新規作成・既存更新の両方。GSIキー属性
//     (id/sku/categoryId/statusId/locationId/deletedAt)は全て素の
//     トップレベル属性であることを確認済み——lambdaSyncPort.tsの
//     コメント参照)。
//   - Category/Location: read+write(findOrCreate — 新規カテゴリ/
//     場所の作成もZAICO同期の正当な範囲、既存のNext.js側実装と同じ)。
//   - InventoryHistory: read+write(このLambdaは読み取らないが、
//     grantWriteDataのみだと将来の変更履歴閲覧機能追加時に権限不足で
//     気づきにくいため、他のBELLO全体の慣行(常にread+write単位で
//     付与)に合わせる——実際に使うのはPutItemのみ)。
//   - ZaicoSyncJob: read+write(checkpoint/lease/heartbeatの読み書き)。
//   - S3(inventory/*): read+write(ZAICO画像のオリジナル保存先は
//     `inventory/`直下——image-processing-workerと違い派生画像限定
//     ではない、ZAICO同期が扱うのは常に「オリジナル画像の新規保存」
//     のため)。
//   - Secrets Manager(bello/zaico-api-token): read専用。このLambda
//     自身の実行ロールはdefineBackend()の管理下にあるため、Next.js
//     SSRコンピュートと違い、Amplify Console側の手動IAM設定なしに
//     ここから直接grantできる(zaicoTokenSecret宣言の上のコメントが
//     説明する「SSRコンピュートへは付与できない」制約は、この
//     Lambda実行ロールには適用されない)。
//   - generate-sku Lambda: lambda:InvokeFunction専用(SKU発番ロジック
//     を複製せず、既存の正しい実装をそのまま呼び出す)。
const categoryTable = backend.data.resources.tables["Category"];
const locationTable = backend.data.resources.tables["Location"];
const inventoryHistoryTable = backend.data.resources.tables["InventoryHistory"];
const zaicoSyncJobTable = backend.data.resources.tables["ZaicoSyncJob"];
// 不具合修正・ZAICO同期重複根絶指示書(2026-08-30) §11.7: ZAICO在庫ID
// 重複作成の根本防止に使う原子的claim用テーブル
// (amplify/data/resource.tsのZaicoSourceLinkモデルコメント参照)。
// このLambda(1件同期のNext.js経路とは別のバックグラウンドworker)も
// 同じテーブルへ書き込むため、Inventory本体と同じ粒度でgrantする。
const zaicoSourceLinkTable = backend.data.resources.tables["ZaicoSourceLink"];

inventoryTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
categoryTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
for (const name of ['InventoryCategory','BarcodeClaim']) backend.data.resources.tables[name].grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);

locationTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
inventoryHistoryTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
zaicoSyncJobTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
backend.data.resources.tables["ZaicoTransitionRecord"].grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
backend.data.resources.tables["StatusMaster"].grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
zaicoSourceLinkTable.grantReadWriteData(backend.zaicoSyncWorker.resources.lambda);
backend.storage.resources.bucket.grantRead(backend.zaicoSyncWorker.resources.lambda, "inventory/*");
backend.storage.resources.bucket.grantPut(backend.zaicoSyncWorker.resources.lambda, "inventory/*");
backend.storage.resources.bucket.grantDelete(backend.zaicoSyncWorker.resources.lambda, "inventory/*");
backend.storage.resources.bucket.grantReadWrite(backend.zaicoSyncWorker.resources.lambda, "zaico-transition/*");
// The transition lasts about a month. Backups outlive the transition, but do
// not accumulate permanently. The off switch itself is never expired.
zaicoTokenSecret.grantRead(backend.zaicoSyncWorker.resources.lambda);
backend.generateSku.resources.lambda.grantInvoke(backend.zaicoSyncWorker.resources.lambda);

backend.zaicoSyncWorker.addEnvironment("INVENTORY_TABLE_NAME", inventoryTable.tableName);
backend.zaicoSyncWorker.addEnvironment("CATEGORY_TABLE_NAME", categoryTable.tableName);
backend.zaicoSyncWorker.addEnvironment("LOCATION_TABLE_NAME", locationTable.tableName);
backend.zaicoSyncWorker.addEnvironment("INVENTORY_HISTORY_TABLE_NAME", inventoryHistoryTable.tableName);
backend.zaicoSyncWorker.addEnvironment("ZAICO_SYNC_JOB_TABLE_NAME", zaicoSyncJobTable.tableName);
backend.zaicoSyncWorker.addEnvironment("ZAICO_TRANSITION_TABLE_NAME", backend.data.resources.tables["ZaicoTransitionRecord"].tableName);
backend.zaicoSyncWorker.addEnvironment("ZAICO_SOURCE_LINK_TABLE_NAME", zaicoSourceLinkTable.tableName);
backend.zaicoSyncWorker.addEnvironment("STORAGE_BUCKET_NAME", backend.storage.resources.bucket.bucketName);
backend.zaicoSyncWorker.addEnvironment("GENERATE_SKU_FUNCTION_NAME", backend.generateSku.resources.lambda.functionName);

// ─────────────────────────────────────────────────────────────────────
// データ整合性の日次監視（2026-09-04 最終フェーズ Phase B）。
// amplify/functions/integrity-monitor/resource.ts のファイル冒頭コメント参照。
//
// 権限の考え方（handler.ts の実装と対になる境界）:
//   - 監視対象のテーブルはすべて **read-only**。孤児・重複・途中状態を
//     数えるだけで、1バイトも書かない。**自動修復はしない**という方針を、
//     コードだけでなく IAM でも強制する。
//   - 書き込みを許すのは、自分の記録（基準値と実行履歴）を置く
//     IntegrityCheckLog テーブルだけ。
//
// テーブルは生CDK（skuCounterTable / priceExecutionLogTable と同じ判断）:
// 画面から直接読み書きするものではなく、GraphQL API へ露出する理由が無い。
// removalPolicy は RETAIN — 基準値が失われると「増えたかどうか」を
// 判定できなくなり、次の実行がすべて NEW に戻ってしまう。
// ─────────────────────────────────────────────────────────────────────
const integrityLogStack = backend.createStack("IntegrityCheckLogStack");
const integrityLogTable = new Table(integrityLogStack, "IntegrityCheckLogTable", {
  partitionKey: { name: "id", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  // 実行履歴は1日1行。1年で自然に消えるよう handler 側が expiresAt を入れる
  // （基準値の行には入れないので消えない）。
  timeToLiveAttribute: "expiresAt",
  removalPolicy: RemovalPolicy.RETAIN,
});
integrityLogTable.grantReadWriteData(backend.integrityMonitor.resources.lambda);
backend.integrityMonitor.addEnvironment("INTEGRITY_LOG_TABLE_NAME", integrityLogTable.tableName);

// 監視対象。すべて read-only で渡す。
//
// **lib/ から import しない。** amplify/backend.ts は ampx が独自の
// ESM文脈で評価するため、lib/ の named export を解決できずデプロイが
// 落ちる。実際に job#233 が次のエラーで失敗した:
//   [SyntaxError] The requested module '../lib/integrity/tables'
//   does not provide an export named 'INTEGRITY_MONITORED_MODELS'
// ローカルの synth:check は別の解決経路を通るため通ってしまう
// （＝ここは実デプロイでしか分からない。同じ轍を踏まないこと）。
// そこでモデル名と環境変数名はここに直接書き、handler.ts が使う
// lib/integrity/tables.ts と食い違っていないことは
// scripts/verify-integrity-monitor.ts がこのファイルを読んで照合する。
const INTEGRITY_MONITOR_TABLES: Record<string, string> = {
  Inventory: "INVENTORY_TABLE_NAME",
  InventoryHistory: "INVENTORY_HISTORY_TABLE_NAME",
  ListingDraft: "LISTING_DRAFT_TABLE_NAME",
  ChannelListing: "CHANNEL_LISTING_TABLE_NAME",
  ProcessingJob: "PROCESSING_JOB_TABLE_NAME",
  ImageProcessingVersion: "IMAGE_PROCESSING_VERSION_TABLE_NAME",
  ZaicoSourceLink: "ZAICO_SOURCE_LINK_TABLE_NAME",
  MercariOrderContext: "MERCARI_ORDER_CONTEXT_TABLE_NAME",
  Conversation: "CONVERSATION_TABLE_NAME",
  Message: "MESSAGE_TABLE_NAME",
  NotificationDelivery: "NOTIFICATION_DELIVERY_TABLE_NAME",
  ZaicoSyncJob: "ZAICO_SYNC_JOB_TABLE_NAME",
};
for (const [model, envName] of Object.entries(INTEGRITY_MONITOR_TABLES)) {
  const table = backend.data.resources.tables[model];
  table.grantReadData(backend.integrityMonitor.resources.lambda);
  backend.integrityMonitor.addEnvironment(envName, table.tableName);
}

// ─────────────────────────────────────────────────────────────────────
// 整合性監視の異常通知（2026-09-04 最終クローズ Phase B）。
//
// ── なぜアプリ本体へ通知コードを足さないのか ──────────────────────
//
// 既存のLINE通知（lib/messaging/lineNotify/）は「問い合わせに対する通知」
// 専用で、重複防止のキーが `channel:conversationId:sourceMessageId` の形に
// 固定されている。監視結果はこの形に当てはまらないため、そこへ相乗りすると
// 通知履歴の意味と冪等性の設計を壊す。
//
// 代わりに、Lambdaが出すログ行をCloudWatchが拾う経路にする。
//
//   Lambda が `[integrity-monitor] ALERT` を出力
//     → メトリクスフィルタが 1 を記録
//       → アラームが ALARM へ遷移
//         → SNS トピックへ通知
//
// ── 何が通知され、何が通知されないか ────────────────────────────
//
// Lambda が ALERT を出すのは `shouldNotify` が真のときだけで、それは
//   FAIL   … 基準値より増えた（新しい異常）
//   ERROR  … 検査そのものができなかった
// の2つに限られる。**PASS は何も出さず、WARNING（基準値の減少）も出さない**
// （lib/integrity/compare.ts）。つまり正常時は静かなまま。
//
// ── 二重送信について ────────────────────────────────────────────
//
// アラームは「状態が変わったとき」にしか通知しない。メトリクスは一致が無い
// 期間に 0 を記録する（defaultValue）ので、異常の直後に必ず OK へ戻る。
// 同じ実行から2通飛ぶことはなく、翌日また異常が出れば改めて1通飛ぶ。
//
// ── 宛先 ────────────────────────────────────────────────────────
//
// SNSトピックまでを用意する。**購読先はここでは登録しない** ——
// メールアドレスやエンドポイントは利用者が決めるもので、こちらが勝手に
// 登録してよいものではない。必要な操作は docs/INTEGRITY_MONITORING.md に
// 記載してある。
// ─────────────────────────────────────────────────────────────────────
const integrityAlarmStack = backend.createStack("IntegrityAlarmStack");

const integrityAlertTopic = new Topic(integrityAlarmStack, "IntegrityAlertTopic", {
  displayName: "BELLO Data Integrity Alert",
});

// メトリクスは**Lambda自身がEMF(Embedded Metric Format)で出す**。
//
// メトリクスフィルタ(AWS::Logs::MetricFilter)を使わないのは、その作成に
// **ロググループが既に存在していること**が要るため。ロググループはLambdaが
// 初回実行時に作るので、まだ一度も走っていないアプリ(本番側)では
// ResourceNotFoundException でスタック全体がロールバックする。
// このファイルの ZAICO Secret のコメントにある「CDK管理外の実体にCFNが
// 触ろうとして落ちる」のと同じ形の事故になる。
//
// EMF は決まった形のJSONをログへ出すだけでCloudWatchが自動でメトリクス化
// するので、CFN側にロググループへの依存が生まれない。handler.ts が毎回
// 0 か 1 を出すため、データ欠損でアラームが張り付くこともない。
new Alarm(integrityAlarmStack, "IntegrityAlertAlarm", {
  alarmName: `bello-integrity-alert-${backend.stack.stackName}`,
  alarmDescription:
    "BELLOのデータ整合性監視が新しい異常[FAIL]を検知したか、検査を完了できなかった[ERROR]場合に発火する。PASSとWARNINGでは発火しない。",
  metric: new Metric({
    namespace: "BELLO/Integrity",
    metricName: "IntegrityAlert",
    statistic: "Sum",
    // 監視は1日1回なので、その実行が入る1時間だけ値が立つ。
    period: Duration.hours(1),
  }),
  threshold: 1,
  evaluationPeriods: 1,
  comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
  // 実行が無い時間帯はデータが無い。そこを異常にしない(次の実行で必ず
  // 0 か 1 が入るので、異常のあとは自動的に OK へ戻る)。
  treatMissingData: TreatMissingData.NOT_BREACHING,
}).addAlarmAction(new SnsAction(integrityAlertTopic));

// ─────────────────────────────────────────────────────────────────────
// 売上月次集計の定期再構築(2026-09-11 世代整合性修正)。
// amplify/functions/sales-aggregate-scheduler/resource.ts のファイル
// 冒頭コメント参照 —— pricing-scheduler / integrity-monitor と同じ
// `defineFunction({ schedule })` + `backend.data.resources.tables[...]`
// のIAM直接付与パターン。新しいAWSサービスの導入にはならない。
//
// 権限の考え方:
//   - Inventory: read-only。全在庫をScanして集計を作り直すだけで、
//     在庫そのものは一切書き換えない。
//   - SalesAggregateSnapshot: read+write(唯一の書き手。世代1行を
//     ConditionExpression付きPutItemで原子的に差し替える)。
//   - SalesAggregateRunStatus: read+write(実行状態の記録専用)。
// ─────────────────────────────────────────────────────────────────────
const salesAggregateSnapshotTable = backend.data.resources.tables["SalesAggregateSnapshot"];
const salesAggregateRunStatusTable = backend.data.resources.tables["SalesAggregateRunStatus"];
// Server-only invocation configuration; clients never receive AWS invocation credentials.
backend.addOutput({ custom: { salesRefresh: {
  functionName: backend.salesAggregateScheduler.resources.lambda.functionName,
  tableName: salesAggregateRunStatusTable.tableName,
  region: Stack.of(salesAggregateRunStatusTable).region,
} } });

const inventoryAnalysisMetadataTable = backend.data.resources.tables["InventoryAnalysisMetadata"];
// Analysis classifications and saved quantity plans are user-managed data.
// Keep both analysis tables when rolling back UI/functions, and never let an
// index/schema update silently replace either table. Other models are unchanged.
for (const table of [inventoryAnalysisMetadataTable, salesAggregateSnapshotTable]) {
  const resources = table.node.scope!.node.findAll().filter((node): node is CfnResource =>
    node instanceof CfnResource && node.cfnResourceType === 'Custom::AmplifyDynamoDBTable');
  if (resources.length !== 1) throw new Error('Analysis table resource must be unambiguous');
  const resource = resources[0];
  // Amplify's inherited DEFAULT-priority sandbox aspects enable GSI replacement
  // and set DESTROY. Apply this only to these two resources, after both aspects.
  Aspects.of(resource).add({ visit(node) {
    if (node !== resource) return;
    resource.applyRemovalPolicy(RemovalPolicy.RETAIN);
    resource.addPropertyOverride('allowDestructiveGraphqlSchemaUpdates', false);
    resource.addPropertyOverride('replaceTableUponGsiUpdate', false);
  } }, { priority: AspectPriority.DEFAULT + 1 });
}
inventoryAnalysisMetadataTable.grantReadData(backend.salesAggregateScheduler.resources.lambda);
backend.salesAggregateScheduler.addEnvironment('INVENTORY_ANALYSIS_METADATA_TABLE_NAME', inventoryAnalysisMetadataTable.tableName);
const analysisSnapshotResources = salesAggregateSnapshotTable.node.scope!.node.findAll().filter((node): node is CfnResource =>
  node instanceof CfnResource && node.cfnResourceType === 'Custom::AmplifyDynamoDBTable');
if (analysisSnapshotResources.length !== 1) throw new Error('Sales snapshot table resource must be unambiguous');
analysisSnapshotResources[0].addPropertyOverride('attributeDefinitions', [
  { attributeName: 'id', attributeType: 'S' },
  { attributeName: 'analysisRetentionGroup', attributeType: 'S' },
  { attributeName: 'analysisRetainUntil', attributeType: 'N' },
]);
analysisSnapshotResources[0].addPropertyOverride('globalSecondaryIndexes', [{
  indexName: 'AnalysisRetention',
  keySchema: [
    { attributeName: 'analysisRetentionGroup', keyType: 'HASH' },
    { attributeName: 'analysisRetainUntil', keyType: 'RANGE' },
  ],
  projection: { projectionType: 'KEYS_ONLY' },
}]);
backend.salesAggregateScheduler.resources.lambda.addToRolePolicy(new PolicyStatement({
  actions: ['dynamodb:Query'], resources: [salesAggregateSnapshotTable.tableArn + '/index/AnalysisRetention'],
}));
if (process.env.AWS_APP_ID === 'd4hkkg7dty2du' && process.env.AWS_BRANCH === 'claude/inventory-management-system-5vbvc7') {
  new ManagedPolicy(salesAggregateSnapshotTable, 'AnalysisRuntime', {
    roles: [Role.fromRoleName(salesAggregateSnapshotTable, 'AnalysisWebRuntime', 'BelloAmplifyStagingComputeRole')],
    statements: [
      new PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem'], resources: [salesAggregateSnapshotTable.tableArn],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['current', 'analysis:g:*', 'analysis:d:*', 'analysis:s:*', 'analysis:h:v3:d:*', 'analysis:h:v3:g:*', 'analysis:h:v3:s:*'] } },
      }),
      new PolicyStatement({ actions: ['dynamodb:ConditionCheckItem'], resources: [inventoryTable.tableArn] }),
      new PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem'], resources: [inventoryAnalysisMetadataTable.tableArn],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['current', 'control', 'audit:*'] } },
      }),
      new PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:ConditionCheckItem'],
        resources: [inventoryAnalysisMetadataTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['quantity-plan', 'quantity-settings'] } },
      }),
      new PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:PutItem'], resources: [inventoryAnalysisMetadataTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['turnover-settings'] } },
      }),
      new PolicyStatement({
        actions: ['dynamodb:GetItem'], resources: [inventoryAnalysisMetadataTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['turnover'] } },
      }),
      new PolicyStatement({
        actions: ['dynamodb:ConditionCheckItem'], resources: [inventoryAnalysisMetadataTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['current'] } },
      }),
    ],
  });
}

// Separate stack avoids data -> function -> data dependency cycles.
if (process.env.AWS_APP_ID === 'd4hkkg7dty2du' && process.env.AWS_BRANCH === 'claude/inventory-management-system-5vbvc7') {
  const refreshStack = backend.createStack('SalesRefreshRuntime');
  new ManagedPolicy(refreshStack, 'SalesRefreshRuntimePolicy', {
    roles: [Role.fromRoleName(refreshStack, 'SalesRefreshWebRole', 'BelloAmplifyStagingComputeRole')],
    statements: [
      new PolicyStatement({
        actions: ['lambda:InvokeFunction'],
        resources: [backend.salesAggregateScheduler.resources.lambda.functionArn],
      }),
      new PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
        resources: [salesAggregateRunStatusTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['current'] } },
      }),
    ],
  });
}

inventoryTable.grantReadData(backend.salesAggregateScheduler.resources.lambda);
categoryTable.grantReadData(backend.salesAggregateScheduler.resources.lambda);
backend.salesAggregateScheduler.addEnvironment("CATEGORY_TABLE_NAME", categoryTable.tableName);
salesAggregateSnapshotTable.grantReadWriteData(backend.salesAggregateScheduler.resources.lambda);
salesAggregateRunStatusTable.grantReadWriteData(backend.salesAggregateScheduler.resources.lambda);
// Queue only the existing singleton ZAICO job; the worker keeps its own scoped permissions.
zaicoSyncJobTable.grantReadWriteData(backend.salesAggregateScheduler.resources.lambda);

backend.salesAggregateScheduler.addEnvironment("INVENTORY_TABLE_NAME", inventoryTable.tableName);
backend.salesAggregateScheduler.addEnvironment("SALES_AGGREGATE_SNAPSHOT_TABLE_NAME", salesAggregateSnapshotTable.tableName);
backend.salesAggregateScheduler.addEnvironment("SALES_AGGREGATE_RUN_STATUS_TABLE_NAME", salesAggregateRunStatusTable.tableName);
backend.salesAggregateScheduler.addEnvironment("ZAICO_SYNC_JOB_TABLE_NAME", zaicoSyncJobTable.tableName);
backend.data.resources.tables["ZaicoTransitionRecord"].grantReadData(backend.salesAggregateScheduler.resources.lambda);
backend.salesAggregateScheduler.addEnvironment("ZAICO_TRANSITION_TABLE_NAME", backend.data.resources.tables["ZaicoTransitionRecord"].tableName);
backend.storage.resources.bucket.grantRead(backend.salesAggregateScheduler.resources.lambda,'zaico-transition/*');
backend.salesAggregateScheduler.addEnvironment('INVENTORY_ARCHIVE_BUCKET',backend.storage.resources.bucket.bucketName);

// Only the existing BELLO host receives the new authenticated inventory/outbound adapter permissions.
if (process.env.AWS_APP_ID === 'd4hkkg7dty2du' && process.env.AWS_BRANCH === 'claude/inventory-management-system-5vbvc7') {
  const outboundStack = backend.createStack('OutboundRuntime');
  const role = Role.fromRoleName(outboundStack, 'ExistingComputeRole', 'BelloAmplifyStagingComputeRole');
  // The public feature renderer can read only these display models. No BASE
  // token, arbitrary table, or write permission is added for the public route.
  new ManagedPolicy(outboundStack,'PublicFeatureReadAccess',{roles:[role],statements:[
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Scan'],resources:
      ['Feature','FeatureItem','BaseItemCache'].map(name=>backend.data.resources.tables[name].tableArn)}),
    new PolicyStatement({actions:['dynamodb:Query'],resources:[backend.data.resources.tables.Feature.tableArn+'/index/featuresBySlug']}),
  ]});
  const writable = ['Inventory','InventoryCategory','BarcodeClaim','OutboundDestination','OutboundBatch','OutboundItem','OutboundSequence','InventoryHistory','ImageProcessingVersion','ZaicoTransitionRecord'].map(name=>backend.data.resources.tables[name].tableArn);
  const readable = ['Category','Location'].map(name=>backend.data.resources.tables[name].tableArn);
  new ManagedPolicy(outboundStack,'RuntimeAccess',{roles:[role],statements:[
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Scan','dynamodb:Query','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem','dynamodb:ConditionCheckItem'],resources:writable}),
    // Arrival transactions check that the selected masters are still active.
    // ConditionCheckItem is required even though these tables are never edited.
    new PolicyStatement({actions:['dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Scan','dynamodb:Query','dynamodb:ConditionCheckItem'],resources:readable}),
    new PolicyStatement({actions:['ses:GetEmailIdentity'],resources:['*']}),
    new PolicyStatement({actions:['ses:SendEmail','ses:SendRawEmail'],resources:[`arn:aws:ses:us-west-2:${outboundStack.account}:identity/bello050401@gmail.com`],conditions:{StringEquals:{'ses:FromAddress':'bello050401@gmail.com'},'ForAllValues:StringEquals':{'ses:Recipients':['bello050401@gmail.com']}}}),
    new PolicyStatement({actions:['s3:GetObject','s3:PutObject','s3:DeleteObject'],resources:[backend.storage.resources.bucket.arnForObjects('inventory/*')]}),
    new PolicyStatement({actions:['s3:ListBucket'],resources:[backend.storage.resources.bucket.bucketArn],conditions:{StringLike:{'s3:prefix':['inventory/outbound/*']}}}),
  ]});
}

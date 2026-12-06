import 'server-only';
import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import outputs from '../../amplify_outputs.json';
import { createSalesRefreshStore } from './salesRefreshLease';
import { createSalesRefreshService } from './salesRefreshService';

function service() {
  const config = (outputs as unknown as { custom?: { salesRefresh?: { region?: string; functionName?: string; tableName?: string } } }).custom?.salesRefresh;
  if (!config?.region || !config.functionName || !config.tableName) throw new Error('Sales refresh is not configured');
  const lambda = new LambdaClient({ region: config.region });
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), { marshallOptions: { removeUndefinedValues: true } });
  return createSalesRefreshService({
    store: createSalesRefreshStore(db, config.tableName), requestId: randomUUID,
    async invoke(event) {
      const response = await lambda.send(new InvokeCommand({ FunctionName: config.functionName, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(event)) }));
      if (response.StatusCode !== 202 || response.FunctionError) throw new Error('Sales refresh invocation was not accepted');
    },
  });
}
export async function startSalesRefresh() { return service().start(); }
export async function readSalesRefresh(runId: string) { return service().read(runId); }

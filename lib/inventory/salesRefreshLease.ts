import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { SALES_AGGREGATE_RUN_STATUS_ID } from './salesAggregateFreshness';
import type { SalesRefreshRow, SalesRefreshStore } from './salesRefreshService';

const conditional = (error: unknown) => error instanceof Error && error.name === 'ConditionalCheckFailedException';

/** Only the fixed current row is ever accessed. Updates preserve prior successful totals. */
export function createSalesRefreshStore(db: Pick<DynamoDBDocumentClient, 'send'>, table: string): SalesRefreshStore {
  const Key = { id: SALES_AGGREGATE_RUN_STATUS_ID };
  async function update(input: Omit<ConstructorParameters<typeof UpdateCommand>[0], 'TableName' | 'Key'>) {
    try { await db.send(new UpdateCommand({ TableName: table, Key, ...input })); return true; }
    catch (error) { if (conditional(error)) return false; throw error; }
  }
  return {
    async read() { return (await db.send(new GetCommand({ TableName: table, Key, ConsistentRead: true }))).Item as SalesRefreshRow | undefined ?? null; },
    async claim(lease, phase, now) {
      return update({
        ConditionExpression: 'attribute_not_exists(#state) OR #state <> :running OR leaseExpiresAt <= :now OR (attribute_not_exists(leaseExpiresAt) AND startedAt <= :legacyCutoff)',
        UpdateExpression: 'SET #state = :running, #phase = :phase, runId = :run, requestId = :request, leaseOwner = :owner, leaseExpiresAt = :expires, startedAt = :started, completedAt = :nil, errorMessage = :nil, published = :false, updatedAt = :started, createdAt = if_not_exists(createdAt, :started), #type = :type, publishedGeneration = if_not_exists(publishedGeneration, :nil)',
        ExpressionAttributeNames: { '#state': 'state', '#phase': 'phase', '#type': '__typename' },
        ExpressionAttributeValues: { ':running': 'RUNNING', ':phase': phase, ':run': lease.runId, ':request': lease.requestId, ':owner': lease.leaseOwner, ':expires': lease.leaseExpiresAt, ':started': lease.startedAt, ':nil': null, ':false': false, ':now': now, ':legacyCutoff': new Date(now - 300_000).toISOString(), ':type': 'SalesAggregateRunStatus' },
      });
    },
    async execute(runId, requestId, owner, now, expires) {
      return update({
        ConditionExpression: '#state = :running AND #phase = :queued AND runId = :run AND requestId = :request AND leaseOwner = :request AND leaseExpiresAt > :now',
        UpdateExpression: 'SET #phase = :executing, leaseOwner = :owner, leaseExpiresAt = :expires, updatedAt = :updated',
        ExpressionAttributeNames: { '#state': 'state', '#phase': 'phase' },
        ExpressionAttributeValues: { ':running': 'RUNNING', ':queued': 'QUEUED', ':executing': 'EXECUTING', ':run': runId, ':request': requestId, ':owner': owner, ':expires': expires, ':now': now, ':updated': new Date(now).toISOString() },
      });
    },
    async finish(lease, phase, fields, now) {
      const names: Record<string, string> = { '#state': 'state', '#phase': 'phase' };
      const values: Record<string, unknown> = { ':running': 'RUNNING', ':phase': phase, ':run': lease.runId, ':request': lease.requestId, ':owner': lease.leaseOwner, ':now': now };
      const assignments = Object.entries({ ...fields, phase: 'FINISHED', updatedAt: new Date(now).toISOString() }).map(([key, value], i) => { names[`#f${i}`] = key; values[`:f${i}`] = value; return `#f${i} = :f${i}`; });
      return update({ ConditionExpression: '#state = :running AND #phase = :phase AND runId = :run AND requestId = :request AND leaseOwner = :owner AND leaseExpiresAt > :now', UpdateExpression: `SET ${assignments.join(', ')} REMOVE leaseOwner`, ExpressionAttributeNames: names, ExpressionAttributeValues: values });
    },
  };
}

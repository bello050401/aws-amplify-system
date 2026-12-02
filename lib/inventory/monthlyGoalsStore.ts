import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { calculateGoals, validGoals, validGoalMonth, type MonthlyGoals } from './monthlyGoals';
import { isWriteConflict } from './quantityPlanning/store';
export function createMonthlyGoalsStore(db: Pick<DynamoDBDocumentClient, 'send'>, table: string) {
  const key = (month: string) => ({ scope: 'control', id: 'sales-goals:' + month });
  async function read(month: string) {
    if (!validGoalMonth(month)) throw Error('INVALID_MONTH');
    const item = (await db.send(new GetCommand({ TableName: table, Key: key(month), ConsistentRead: true }))).Item;
    if (!item) return { month, revision: 0, goals: null };
    const goals: unknown = JSON.parse(item.valueJson);
    if (!Number.isSafeInteger(item.revision) || item.revision <= 0 || !validGoals(goals) || calculateGoals(goals).error) throw Error('INVALID_SAVED_GOALS');
    return { month, revision: item.revision as number, goals };
  }
  async function save(month: string, expectedRevision: number, goals: MonthlyGoals, actor: string) {
    if (!validGoalMonth(month) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 2147483647 ||
        !validGoals(goals) || calculateGoals(goals).error || !actor) return { status: 'invalid' as const };
    const revision = expectedRevision + 1, now = new Date().toISOString();
    const item = { ...key(month), revision, valueJson: JSON.stringify(goals), changedBy: actor, changedAt: now,
      createdAt: now, updatedAt: now, __typename: 'InventoryAnalysisMetadata' };
    try {
      await db.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: table, Item: item, ...(expectedRevision === 0 ? { ConditionExpression: 'attribute_not_exists(id)' } :
          { ConditionExpression: '#revision = :expected', ExpressionAttributeNames: { '#revision': 'revision' }, ExpressionAttributeValues: { ':expected': expectedRevision } }) } },
        { Put: { TableName: table, Item: { ...item, scope: 'audit:sales-goals:' + month, id: String(revision).padStart(10, '0') }, ConditionExpression: 'attribute_not_exists(id)' } },
      ] }));
      return { status: 'ok' as const, month, revision, goals };
    } catch (error) {
      if (isWriteConflict(error)) return { status: 'conflict' as const };
      throw error;
    }
  }
  return { read, save };
}

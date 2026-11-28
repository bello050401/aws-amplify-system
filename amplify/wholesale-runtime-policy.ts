import { PolicyStatement } from 'aws-cdk-lib/aws-iam';

/** Commit only verified listing and candidate references together with the wholesale receipt. */
export function wholesaleRuntimePolicies(channelArn: string, yahooArn: string, candidateArn: string) {
  const conditions = { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } };
  return [
    new PolicyStatement({ actions: ['dynamodb:UpdateItem', 'dynamodb:ConditionCheckItem'], resources: [channelArn], conditions }),
    new PolicyStatement({ actions: ['dynamodb:GetItem'], resources: [yahooArn] }),
    new PolicyStatement({ actions: ['dynamodb:ConditionCheckItem'], resources: [yahooArn, candidateArn], conditions }),
  ];
}

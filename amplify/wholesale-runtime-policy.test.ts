import assert from 'node:assert/strict';
import test from 'node:test';
import { App, Stack } from 'aws-cdk-lib';
import { ManagedPolicy, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Template } from 'aws-cdk-lib/assertions';
import { wholesaleRuntimePolicies } from './wholesale-runtime-policy';

test('wholesale runtime policy grants exact resources and transaction-only writes', () => {
  const app = new App(), stack = new Stack(app, 'WholesalePolicyCheck');
  const role = new Role(stack, 'Runtime', { assumedBy: new ServicePrincipal('amplify.amazonaws.com') });
  const arns = ['ChannelListing', 'YahooAuctionListing', 'Candidates'].map(n => `arn:aws:dynamodb:us-west-2:123456789012:table/${n}`);
  new ManagedPolicy(stack, 'WebAccess', { roles: [role], statements: wholesaleRuntimePolicies(arns[0], arns[1], arns[2]) });
  const policies = Template.fromStack(stack).findResources('AWS::IAM::ManagedPolicy');
  const statements = Object.values(policies)[0].Properties.PolicyDocument.Statement;
  assert.equal(statements.length, 3);
  assert.deepEqual(statements[0].Action, ['dynamodb:UpdateItem', 'dynamodb:ConditionCheckItem']);
  assert.equal(statements[0].Resource, arns[0]);
  assert.equal(statements[1].Action, 'dynamodb:GetItem');
  assert.equal(statements[1].Resource, arns[1]);
  assert.equal(statements[1].Condition, undefined);
  assert.equal(statements[2].Action, 'dynamodb:ConditionCheckItem');
  assert.deepEqual(statements[2].Resource, [arns[1], arns[2]]);
  for (const i of [0, 2]) assert.deepEqual(statements[i].Condition, { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } });
});

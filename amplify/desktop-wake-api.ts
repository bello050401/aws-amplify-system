import {Code,FunctionRuntime,type IGraphqlApi} from 'aws-cdk-lib/aws-appsync';
import {PolicyStatement,type IRole} from 'aws-cdk-lib/aws-iam';

// Installed data-schema has a.subscription(), but rejects identityPool with
// a.handler.custom(). Native IAM SDL + scoped resolvers use the existing API and
// avoids granting identity-pool/public/Cognito users any new auth scope.
export function withDesktopWakeSchema<T extends {transform:()=>{schema:string}}>(schema:T):T{
 return {...schema,transform:()=>{
  const derived=schema.transform();
  const fields='jobId: String!, candidateId: String!, snapshot: String!, windowStart: Float!, windowEnd: Float!, wakeKey: String!';
  const add=(s:string,type:string,field:string)=>new RegExp(`type ${type}\\s*\\{`).test(s)?s.replace(new RegExp(`type ${type}\\s*\\{`),`type ${type} {\n${field}\n`):s+`\ntype ${type} { ${field} }\n`;
  let s=add(derived.schema,'Mutation',`publishDesktopWake(${fields}): DesktopWake @aws_iam`);
  s=add(s,'Subscription','onDesktopWake: DesktopWake @aws_iam @aws_subscribe(mutations: ["publishDesktopWake"])');
  s+='\ntype DesktopWake @aws_iam { jobId: String! candidateId: String! snapshot: String! windowStart: Float! windowEnd: Float! wakeKey: String! }\n';
  return {...derived,schema:s};
 }} as T;
}
export function desktopWakeResolverCode(arn:string,roleName:string|undefined,publish:boolean):string{
 // Token strings are resolved by CDK. Exact IAM ARN or its complete STS role
 // boundary only. These are server configuration, never event input.
 return `import {util} from '@aws-appsync/utils';
export function request(ctx) {
 const allowed=${JSON.stringify(arn)}, role=${JSON.stringify(roleName??'')};
 const principal=ctx.identity && ctx.identity.userArn;
 const prefix='arn:aws:sts::'+allowed.split(':')[4]+':assumed-role/'+role+'/';
 if(!allowed || !principal || !(principal===allowed || (role && principal.startsWith(prefix) && principal.length>prefix.length))) util.unauthorized();
 ${publish?`for(const key of ['jobId','candidateId','snapshot','wakeKey']) {
  const value=ctx.args[key];
  if(!value || value.length!==64 || !value.split('').every(c=>'0123456789abcdef'.includes(c))) util.error('DESKTOP_WAKE_INVALID');
 }
 if(ctx.args.windowStart<0 || ctx.args.windowEnd<=ctx.args.windowStart) util.error('DESKTOP_WAKE_INVALID');`:''}
 return {payload:${publish?'ctx.args':'null'}};
}
export function response(ctx) { return ${publish?'ctx.result':'null'}; }`;
}
export function configureDesktopWakeApi(api:IGraphqlApi,publisher:IRole,subscriberArn=''){
 if(subscriberArn&&!/^arn:aws:iam::\d{12}:(?:role\/[A-Za-z0-9_+=,.@/-]+|user\/[A-Za-z0-9_+=,.@/-]+)$/.test(subscriberArn))throw Error('DESKTOP_WAKE_SUBSCRIBER_ARN_INVALID');
 const ds=api.addNoneDataSource('DesktopWakeHints');
 const fields=['jobId','candidateId','snapshot','windowStart','windowEnd','wakeKey'];
 ds.createResolver('PublishDesktopWake',{typeName:'Mutation',fieldName:'publishDesktopWake',runtime:FunctionRuntime.JS_1_0_0,code:Code.fromInline(desktopWakeResolverCode(publisher.roleArn,publisher.roleName,true))});
 const roleName=subscriberArn.includes(':role/')?subscriberArn.split('/').at(-1):undefined;
 ds.createResolver('SubscribeDesktopWake',{typeName:'Subscription',fieldName:'onDesktopWake',runtime:FunctionRuntime.JS_1_0_0,code:Code.fromInline(desktopWakeResolverCode(subscriberArn,roleName,false))});
 const fieldArns=(type:string,names:string[])=>names.map(n=>`${api.arn}/types/${type}/fields/${n}`);
 publisher.addToPrincipalPolicy(new PolicyStatement({actions:['appsync:GraphQL'],resources:[...fieldArns('Mutation',['publishDesktopWake']),...fieldArns('DesktopWake',fields)]}));
 // Deliberately no subscriber policy attachment. Parent reviews the exact
 // Subscription/onDesktopWake + DesktopWake fields grant on the EXISTING role.
 return [...fieldArns('Subscription',['onDesktopWake']),...fieldArns('DesktopWake',fields)];
}

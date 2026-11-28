import {fromIni} from '@aws-sdk/credential-providers';
import {SecretsManagerClient,GetSecretValueCommand} from '@aws-sdk/client-secrets-manager';
import {YahooWebSession} from '../../lib/listing/yahooAuction/webHttpSession';
import {yahooRuntimeConfig} from '../../lib/listing/yahooAuction/webHttpRuntime';
async function main(){
 const c=yahooRuntimeConfig();if(!c)throw Error('NOT_CONFIGURED');
 const sm=new SecretsManagerClient({region:c.region,credentials:fromIni({profile:'Bello'})});
 const secret=await sm.send(new GetSecretValueCommand({SecretId:c.secretArn,VersionStage:'AWSCURRENT'}));
 const opened=YahooWebSession.fromStoredSession(secret.SecretString??'');if(!opened.ok)throw Error(opened.code);
 console.log(JSON.stringify(await opened.value.reviewPriceOnlyEdit('l1253936497',47500,47499),null,2));
}
main().catch(e=>{console.error(e?.code??e?.message??'READ_ONLY_AUDIT_FAILED');process.exitCode=1;});

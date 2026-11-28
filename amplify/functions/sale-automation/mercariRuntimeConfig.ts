/** Existing private worker resources only. No frontend outputs or caller-supplied secret. */
export function mercariHttpsRuntimeConfig(){
 const region='us-west-2',slotTable=process.env.MERCARI_HTTP_SLOT_TABLE,attemptTable=process.env.MERCARI_HTTP_ATTEMPT_TABLE,linkTable=process.env.MERCARI_HTTP_LINK_TABLE;
 if((process.env.AWS_REGION??region)!==region||[slotTable,attemptTable,linkTable].some(value=>typeof value!=='string'||!/^[A-Za-z0-9_.-]{3,255}$/.test(value)))return null;
 return {region,secretArn:'arn:aws:secretsmanager:us-west-2:203918843421:secret:bello/mercari-web-session-staging-nH5fLy',slotTable:slotTable!,attemptTable:attemptTable!,linkTable:linkTable!};
}

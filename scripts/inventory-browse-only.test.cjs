const assert=require('node:assert/strict')
const test=require('node:test')
const {build}=require('esbuild')
test('inventory editors keep changes, viewers browse, only admins see sales',async()=>{
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './lib/amplify/requireInventoryUser';export * from './lib/mobile/session'"},
  platform:'node',format:'cjs',bundle:true,write:false,
  plugins:[{name:'auth-fixture',setup(b){
   b.onResolve({filter:/^(next\/headers|next\/server|aws-amplify\/auth\/server|\.\/userPoolServer|\.\/requestCache|\.\/cognitoTransientError)$/},()=>({path:'fixture',namespace:'test'}))
   b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`
    export const cookies=async()=>({get:()=>null}),NextResponse={},requestCache=f=>f,isCognitoRateLimitError=()=>false
    export const runWithUserPoolServerContext=({operation})=>operation({})
    export const fetchAuthSession=async()=>({tokens:{accessToken:{payload:{sub:'test','cognito:groups':[global.role]}}}})
   `}))
  }}]})
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,require)
 const api=mod.exports
 for(const role of ['EDITOR','VIEWER','ADMIN']){
  global.role=role
  const admin=role==='ADMIN'
  const edit=role!=='VIEWER'
  assert.equal(await api.getInventoryRole(),role)
  assert.equal(api.canEditInventory(role),edit)
  assert.equal(api.canHardDeleteInventory(role),edit)
  assert.equal((await api.getVerifiedInventoryAccess()).kind==='authorized',true)
  assert.equal((await api.getMobileSession()).role,role)
  assert.equal((await api.getMobileSession(true)).ok,admin)
  for(const f of ['ecListing','sales'])assert.equal((await api.requireMobileFeature(f)).ok,f==="sales"?admin:edit)
 }
 delete global.role
})

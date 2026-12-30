const fs=require('node:fs'),path=require('node:path')
const dir=path.resolve(__dirname,'../artifacts/office-sale-runs')
fs.mkdirSync(dir,{recursive:true})
function report(payload){
 const file=path.join(dir,'last-tick.log')
 const data=JSON.stringify({at:new Date().toISOString(),...payload})
 fs.writeFileSync(file+'.tmp',data)
 fs.renameSync(file+'.tmp',file)
 if(payload.error||payload.rows?.length)fs.appendFileSync(path.join(dir,new Date().toISOString().slice(0,10)+'.ndjson'),data+'\n')
}
require('./office-sale-role.cjs').run().then(rows=>report({rows})).catch(e=>{report({error:e.name});process.exitCode=1})

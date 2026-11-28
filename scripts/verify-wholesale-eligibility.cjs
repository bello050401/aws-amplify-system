const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),esbuild=require('esbuild');
(async()=>{
 const output=path.resolve('artifacts/wholesale-safe-final/eligibility.test.cjs');fs.mkdirSync(path.dirname(output),{recursive:true});
 // Use the unchanged real normalizer without loading its unrelated authenticated master store.
 const source=fs.readFileSync('lib/inventory/masters.ts','utf8');
 const normalizer=source.match(/export function normalizeMasterName\(name: string\): string \{[\s\S]*?\n\}/)?.[0];
 if(!normalizer)throw Error('Cannot locate the actual category normalizer');
 await esbuild.build({entryPoints:['lib/listing/ecEligibility.test.ts'],outfile:output,bundle:true,platform:'node',format:'cjs',plugins:[{name:'isolate-master-storage',setup(b){b.onLoad({filter:/[\\/]inventory[\\/]masters\.ts$/},()=>({contents:normalizer,loader:'ts'}));}}]});
 execFileSync(process.execPath,['--test',output],{stdio:'inherit'});
})().catch(e=>{console.error(e);process.exitCode=1});

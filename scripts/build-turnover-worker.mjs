import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';
const root=fileURLToPath(new URL('../',import.meta.url)),option=process.argv.indexOf('--out-dir');
const out=path.resolve(option>=0?process.argv[option+1]:path.join(root,'mobile/dist'));
fs.mkdirSync(out,{recursive:true});
buildSync({entryPoints:[path.join(root,'mobile/src/workers/turnoverReport.worker.ts')],outfile:path.join(out,'turnover-report-worker.js'),bundle:true,platform:'browser',format:'iife',target:['es2020'],minify:true,legalComments:'none',sourcemap:false});
console.log('Self-contained turnover calculation worker packaged.');

import 'server-only';
import categories from '../listing/commonCategories.json';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';

const file='lib/listing/commonCategories.json';
const baseline=JSON.stringify(categories,null,2)+'\n';
const example=JSON.stringify({file,categoryId:'dining-chair',from:'ダイニングチェア',to:'ダイニング用チェア'});
const guidance=`対応操作は実リポジトリの出品カテゴリ表示名1件の置換です。次のJSONだけを指定してください: ${example}。APIカテゴリID・価格・在庫・公開状態は変更できません。`;
const label=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=60&&s===s.trim()&&/^[\p{L}\p{N} ・（）()ー-]+$/u.test(s)&&!/様|さま|さん|御中|専用|予約者|担当者|お客|\b0\d[\d\s()+-]{7,}\b/.test(s);
function command(text:string){
 if(typeof text!=='string'||text.length>5000)throw Error('OFFICE_DEVELOPMENT_INPUT_INVALID');
 let v:unknown;try{v=JSON.parse(text.trim());}catch{throw Error('OFFICE_DEVELOPMENT_UNSUPPORTED: '+guidance);}
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('OFFICE_DEVELOPMENT_UNSUPPORTED: '+guidance);
 const obj=v as Record<string,unknown>;
 if(Object.keys(obj).sort().join(',')!=='categoryId,file,from,to'||obj.file!==file||typeof obj.categoryId!=='string'||!/^[a-z0-9-]{1,60}$/.test(obj.categoryId)||!label(obj.from)||!label(obj.to))throw Error('OFFICE_DEVELOPMENT_UNSUPPORTED: '+guidance);
 if(obj.from===obj.to)throw Error('OFFICE_DEVELOPMENT_NO_CHANGE: 変更前後の表示名が同じです。');
 return {categoryId:obj.categoryId,from:obj.from,to:obj.to};
}
function verify(before:typeof categories,after:typeof categories,id:string,from:string,to:string){
 if(!Array.isArray(after)||after.length!==before.length)throw Error('OFFICE_DEVELOPMENT_VALIDATION_FAILED');
 const old=before.filter(r=>r.id===id),next=after.filter(r=>r.id===id);
 if(old.length!==1||next.length!==1||old[0].label!==from||next[0].label!==to)throw Error('OFFICE_DEVELOPMENT_VALIDATION_FAILED');
 const restored=after.map(r=>r.id===id?{...r,label:from}:r);
 if(JSON.stringify(restored)!==JSON.stringify(before)||new Set(after.map(r=>r.id)).size!==after.length)throw Error('OFFICE_DEVELOPMENT_VALIDATION_FAILED');
 if(after.some(r=>r.id!==id&&r.label===to))throw Error('OFFICE_DEVELOPMENT_DUPLICATE_LABEL');
}
function diff(before:string,after:string){
 const a=before.trimEnd().split('\n'),b=after.trimEnd().split('\n');
 const changed=a.flatMap((line,i)=>line===b[i]?[]:[i]);
 if(a.length!==b.length||changed.length!==1)throw Error('OFFICE_DEVELOPMENT_DIFF_INVALID');
 const i=changed[0],start=Math.max(0,i-3),end=Math.min(a.length,i+4),lines=[];
 for(let j=start;j<end;j++){if(j===i)lines.push('-'+a[j],'+'+b[j]);else lines.push(' '+a[j]);}
 return `--- a/${file}\n+++ b/${file}\n@@ -${start+1},${end-start} +${start+1},${end-start} @@\n${lines.join('\n')}\n`;
}

/** Isolated deterministic source edit; never evaluates instructions, launches a shell, or changes the repository. */
export async function development(text:string):Promise<{facts:string;artifact:string}>{
 const natural=text.trim();
 if(natural.length<=2500&&!/^[{[]/.test(natural)&&/(動物の森|どうぶつの森|あつ森|森のオフィス|AIオフィス|オフィスの内装|オフィスの背景)/i.test(natural)&&/(寄せ|っぽ|風に|内装|雰囲気|背景|プレビュー|見た目|動作|団らん|談らん|模様替え|森に)/.test(natural)&&!/(削除|課金|送信|公開|価格|権限|本番|在庫|実行|コマンド|認証|データベース|売上|機能)/.test(natural)){
  const theme=/夕|夜/.test(natural)?'dusk':/緑|ミント/.test(natural)?'mint':'forest';
  const label={forest:'木漏れ日の家具店',dusk:'夕暮れの家具店',mint:'新緑の家具店'}[theme];
  return {facts:JSON.stringify({theme,mode:'preview'}),artifact:'内装プレビュー「'+label+'」\n窓のないシンプルな部屋に木の机を配置し、リス・くま・うさぎが、作業中はパソコンを操作し、待機中は談らんするデザインです。プレビューのみで、設定変更や公開は行っていません。'};
 }
 const request=command(text);
 const original:typeof categories=JSON.parse(baseline),target=original.find(r=>r.id===request.categoryId);
 if(!target)throw Error('OFFICE_DEVELOPMENT_TARGET_NOT_FOUND: 許可されたカテゴリIDを指定してください。');
 if(target.label!==request.from)throw Error('OFFICE_DEVELOPMENT_SOURCE_MISMATCH: 現在の表示名と変更前の指定が一致しません。');
 const changed=original.map(r=>r.id===request.categoryId?{...r,label:request.to}:r);
 verify(original,changed,request.categoryId,request.from,request.to);
 const workspace=await mkdtemp(join(tmpdir(),'bello-office-dev-'));
 try{
  const beforeDir=join(workspace,'before'),afterDir=join(workspace,'after');
  await mkdir(beforeDir);await mkdir(afterDir);
  const beforePath=join(beforeDir,'commonCategories.json'),afterPath=join(afterDir,'commonCategories.json');
  await writeFile(beforePath,baseline,{encoding:'utf8',flag:'wx'});
  await writeFile(afterPath,JSON.stringify(changed,null,2)+'\n',{encoding:'utf8',flag:'wx'});
  const persistedBefore=await readFile(beforePath,'utf8'),persistedAfter=await readFile(afterPath,'utf8');
  if(persistedBefore!==baseline)throw Error('OFFICE_DEVELOPMENT_BASELINE_CHANGED');
  verify(JSON.parse(persistedBefore),JSON.parse(persistedAfter),request.categoryId,request.from,request.to);
  const patch=diff(persistedBefore,persistedAfter);
  const facts=JSON.stringify({status:'succeeded',source:file,sourceBasis:'ワーカーにバンドルされた実リポジトリJSON。最新のリモートHEAD取得ではありません。',categoryId:request.categoryId,from:request.from,to:request.to,baselineSha256:createHash('sha256').update(baseline).digest('hex'),checks:['タスク固有の一時ディレクトリへ実ファイルを作成・再読込','JSON解析成功','変更対象ID・変更前表示名の一致','表示名以外の全データ不変','カテゴリID一意・表示名衝突なし','unified diffの変更行が1行'],limits:'一時コピーのみ変更。リポジトリ・本番・価格・公開状態は未変更。シェル・任意コード・npm等の外部テストは未実行。',example});
  return {facts,artifact:`${facts}\n\n${patch}`};
 }finally{
  const parent=resolve(tmpdir())+sep;
  if(!resolve(workspace).startsWith(parent)||!workspace.split(/[\\/]/).pop()?.startsWith('bello-office-dev-'))throw Error('OFFICE_DEVELOPMENT_CLEANUP_PATH_INVALID');
  await rm(workspace,{recursive:true,force:true});
 }
}

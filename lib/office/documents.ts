import {check} from './model'
import {get,put,tx,limit} from './store'
export type Doc={hash:string;count:number;size:number;id:string}
export type Piece={part:string;size:number;digest:string}
export const readPiece=(id:string,index:number)=>get<Piece>(String(index),'doc#'+id)
export async function savePiece(id:string,owner:string,index:number,part:string,digest:string){
 check(Number.isSafeInteger(index)&&index>=0&&typeof part==='string'&&part.length>0&&part.length<=24000&&typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest))
 const exists=await readPiece(id,index)
 if(exists){check(exists.part===part&&exists.digest===digest);return}
 const prev=index?await readPiece(id,index-1):null
 check(!index||prev?.digest===digest)
 const size=(prev?.size??0)+part.length
 await tx([put(String(index),{part,size,digest},undefined,'doc#'+id),limit(owner+new Date().toISOString().slice(0,16),120,'docLimit')])
}
export async function documentFor(id:string,d:Doc,preview:string){
 check(d&&Number.isSafeInteger(d.count)&&d.count>0&&Number.isSafeInteger(d.size))
 const first=await readPiece(id,0),last=await readPiece(id,d.count-1)
 check(last?.digest===d.hash&&last.size===d.size&&first?.part.startsWith(preview)&&preview.length>=100,'指示書の全体が保存されていません。再送してください。')
 return {id,hash:d.hash,count:d.count,size:d.size}
}
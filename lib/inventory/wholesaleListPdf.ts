import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {PDFDocument,rgb,type PDFFont} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import sharp from 'sharp';
import type {WholesaleListItem} from './wholesaleList';
function lines(text:string,font:PDFFont,size:number,width:number){const out:string[]=[];let line='';for(const char of text){if(font.widthOfTextAtSize(line+char,size)>width&&line){out.push(line);line='';}line+=char;}if(line)out.push(line);return out;}
/** Receives only an explicit public DTO. No source rows, prices, notes or suppliers. */
export async function createWholesaleListPdf(items:WholesaleListItem[],photo:(id:string)=>Promise<Uint8Array|null>,scope?:"catalog"){
 const title=scope?"BELLO 商品リスト":"BELLO 業者間商品リスト";
 if(!items.length||items.length>100)throw Error('1〜100件の商品を選択してください。');
 // Full static TrueType embedding is intentional: fontkit subsets dropped Japanese glyphs in rendered QA.
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);const font=await pdf.embedFont(await readFile(path.join(process.cwd(),'public/fonts/NotoSansJP-Regular.ttf')),{subset:false});
 pdf.setTitle(title);pdf.setProducer('BELLO');
 const pageCount=Math.ceil(items.length/5),date=new Date().toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'});
 for(let index=0;index<items.length;index+=5){
  const page=pdf.addPage([595.28,841.89]);const text=(s:string,x:number,y:number,size=11)=>page.drawText(s,{x,y,size,font,color:rgb(.12,.23,.2)});
  text(title,36,800,19);text(`${date} 作成  /  ${items.length}商品`,36,778,9);
  for(let offset=0;offset<Math.min(5,items.length-index);offset++){
   const item=items[index+offset],top=751-offset*137;
   page.drawLine({start:{x:36,y:top},end:{x:559,y:top},thickness:.5,color:rgb(.8,.85,.82)});
   let image=null;try{const source=await photo(item.id);if(source){let jpeg:Buffer=Buffer.alloc(0);for(const [size,quality] of [[220,70],[180,50],[140,35],[100,25]]){jpeg=await sharp(source,{limitInputPixels:40_000_000}).rotate().resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).jpeg({quality}).toBuffer();if(jpeg.length<=7000)break;}image=await pdf.embedJpg(jpeg);}}catch{/* Isolated missing photo; never substitute another item's picture. */}
   if(image){const fit=image.scaleToFit(108,108);page.drawImage(image,{x:36+(108-fit.width)/2,y:top-119+(108-fit.height)/2,width:fit.width,height:fit.height});}else text('写真なし',52,top-67,10);
   // Public names are bounded to 240 characters. Seven 12pt lines fit above quantity.
   const title=lines(item.name,font,10,393);title.forEach((line,i)=>text(line,160,top-17-i*12,10));
   text(`数量：${item.quantity}点`,160,top-118,12);
   if(item.managementNumber)lines(`管理番号：${item.managementNumber}`,font,8,260).forEach((line,i)=>text(line,295,top-108-i*10,8));
  }
  text(`${Math.floor(index/5)+1} / ${pageCount}`,530,28,9);
 }
 const bytes=await pdf.save();if(bytes.length>4_400_000)throw Error('PDFが大きすぎます。選択する商品を減らしてください。');return bytes;
}

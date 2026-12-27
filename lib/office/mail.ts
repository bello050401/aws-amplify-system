import {check,hash} from './model';
export const sender='bello050401@gmail.com';
export type Letter={to:string;subject:string;body:string};
export function letter(input:Partial<Letter>):Letter{
 const {to,subject,body}=input;
 check(typeof to==='string'&&to.length<=254&&/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(to)&&!/[\r\n]/.test(to),'宛先は1件のみです。');
 check(typeof subject==='string'&&subject.trim()&&subject.length<=120&&!Array.from(subject).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)&&typeof body==='string'&&body.trim()&&body.length<=8000&&!body.includes('\0'),'件名と本文を確認してください。');
 return {to,subject,body};
}
export const signature=(id:string,version:string,actor:string,manual:string,m:Letter)=>hash(JSON.stringify([id,version,actor,manual,sender,letter(m)]));
export type PendingMail={id:string;actor:string;version:string;expires:number;digest:string;letter:Letter};
export function rawMail(m:Letter){
 const {to,subject,body}=letter(m);
 const words=Array.from(subject).reduce<string[]>((a,c)=>{if(Buffer.byteLength(a.at(-1)!+c)>42)a.push('');a[a.length-1]+=c;return a},['']);
 const encoded=words.map(w=>'=?UTF-8?B?'+Buffer.from(w).toString('base64')+'?=').join('\r\n ');
 return Buffer.from(['From: '+sender,'To: '+to,'Subject: '+encoded,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',Buffer.from(body).toString('base64').match(/.{1,76}/g)!.join('\r\n')].join('\r\n')).toString('base64url');
}

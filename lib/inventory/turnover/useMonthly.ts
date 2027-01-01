import {useEffect,useState} from 'react';
import {currentKey,monthKey,monthNumber,type Report,type Metric} from './monthly';
export type LoadMonth=(month:string,signal:AbortSignal)=>Promise<Report>;
export function useMonthly(load:LoadMonth,today:string,offline=false){
 const current=today||currentKey();
 const [month,select]=useState(()=>monthKey(monthNumber(current)-1));
 const [metric,change]=useState<Metric>('count');
 const [data,setData]=useState<Report>();
 const [first,setFirst]=useState('2023-01');
 const [failed,setFailed]=useState(false);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setFailed(false);setData(undefined);
  if(!offline)void load(month,controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   if(result.month!==month)throw Error();
   setFirst(result.first<current?result.first:current);
   setData(result);
  }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
  return ()=>controller.abort();
 },[load,offline,month,revision,current]);
 const year=month.slice(0,4);
 const years=Array.from({length:Math.max(1,Number(current.slice(0,4))-Number(first.slice(0,4))+1)},(_,i)=>String(Number(current.slice(0,4))-i));
 const months=Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
 function switchYear(y:string){
  const next=y+month.slice(4);
  select(next>current?current:next<first?first:next);
 }
 return {month,year,years,months,first,current,select,switchYear,metric,change,failed,retry:()=>setRevision(n=>n+1),data:data?.month===month&&!offline?data:undefined};
}

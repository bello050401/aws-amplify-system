import {quarterAverages,averageHint} from './salesTrendPeriods';
import {useState} from 'react';
import type {SalesSummaryView} from './salesViewTypes';

type Block = Pick<SalesSummaryView,'year'|'month'|'trend'|'aggregateGeneration'|'firstSalesMonth'>;
type ReadYear = (year:number,month:number)=>Promise<Block>;
const label = (p:{year:number;month:number})=>p.year+'年'+p.month+'月';

// Parent remounts on month or snapshot change. Each extra request is one existing 12-month summary.
export function useSalesTrend(initial:Block,read:ReadYear) {
  const [history,setHistory]=useState<Block[]>([]);
  const [interval,setIntervalMonths]=useState(1);
  const [years,setYears]=useState(1);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const points=[initial,...history.slice(0,years-1)].reverse().flatMap(b=>b.trend);
  const first=initial.firstSalesMonth;
  const earliest=first ? Math.min(2023*12+1,Number(first.slice(0,4))*12+Number(first.slice(5))) : 0;
  const maxYears=Math.min(initial.year-1999, earliest ? Math.max(3,Math.ceil((initial.year*12+initial.month-earliest+1)/12)) : first===null ? 3 : Infinity);
  async function select(target:number) {
    if(busy||target<1||target>maxYears||target===years)return;
    setError('');
    if(target<=history.length+1){setYears(target);return;}
    setBusy(true);
    try {
      const next=[...history];
      while(next.length<target-1){
        const year=initial.year-next.length-1;
        const block=await read(year,initial.month);
        if(block.year!==year||block.month!==initial.month||block.trend.length!==12||
          block.trend.every(p=>p.status==='error'))throw Error();
        if(block.aggregateGeneration!==initial.aggregateGeneration){
          setError('集計が更新されました。画面を再読み込みしてください。');
          return;
        }
        next.push(block);
      }
      setHistory(next);
      setYears(target);
    }catch{setError('過去の推移を取得できませんでした。もう一度期間を選んでください。');}
    finally{setBusy(false);}
  }
  const choices=Array.from({length:maxYears},(_,i)=>({n:i+1,text:(i+1)+'年'}));
  const intervals=[{n:1,text:'1か月ごと'},{n:3,text:'3か月ごと'},{n:6,text:'6か月ごと'},{n:12,text:'1年ごと'}];
  const range=points.length ? label(points[0])+' ～ '+label(points[points.length-1]) : '';
  return {points:interval!==1?quarterAverages(points,first,undefined,interval):points,years,choices,select,busy,range,
    interval,setIntervalMonths,intervals,hint:averageHint(interval),
    note:busy?'読み込み中…':error||(years>=maxYears&&first?'売上記録は'+first.replace('-','年')+'月からです。':'')};
}

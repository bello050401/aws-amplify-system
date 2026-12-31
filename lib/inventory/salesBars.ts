export type SalesBar = {
  year:number; half:0|1|2; from:number; to:number; total:number; incomplete:boolean;
};
export type SalesBars = {halves:SalesBar[]; years:SalesBar[]};
type Monthly = {yearMonth:string; totalSales:number};

// The published snapshot is complete: a month without transactions inside
// its coverage is a real zero. Do not fabricate months beyond that coverage.
export function salesBars(rows:readonly Monthly[], through:string, rebuiltAt:string):SalesBars {
  const result:SalesBars={halves:[],years:[]};
  const time=Date.parse(rebuiltAt);
  if(!Number.isFinite(time))return result;
  const current=new Date(time+9*3600000).toISOString().slice(0,7);
  const end=current<through?current:through;
  const amounts=new Map(rows.filter(r=>r.yearMonth<=end&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(r.yearMonth)).map(r=>[r.yearMonth,r.totalSales]));
  const first=[...amounts.keys()].sort()[0];
  if(!first)return result;
  for(let year=Number(first.slice(0,4));year<=Number(end.slice(0,4));year++){
    for(let m=1;m<=12;m++){
      const ym=year+'-'+String(m).padStart(2,'0');
      if(ym<first||ym>end)continue;
      for(const half of [0,m<=6?1:2] as const){
        const bars=half?result.halves:result.years;
        let bar=bars[bars.length-1];
        if(!bar||bar.year!==year||bar.half!==half){
          bar={year,half,from:m,to:m,total:0,incomplete:true};
          bars.push(bar);
        }
        bar.total+=amounts.get(ym)??0;
        bar.to=m;
        bar.incomplete=ym===current||bar.to-bar.from+1<(half?6:12);
      }
    }
  }
  return result;
}
export const barYear=(b:SalesBar)=>String(b.year).slice(2)+(b.half===1?'上':b.half===2?'下':'年');
export const barAmount=(b:SalesBar)=>Math.round(b.total/10000).toLocaleString('ja-JP');
export function barDetail(b:SalesBar){
  return b.year+'年'+b.from+(b.from===b.to?'':'〜'+b.to)+'月'+(b.incomplete?'（期間途中）':'')+'　¥'+b.total.toLocaleString('ja-JP');
}
export const barsHint='上期は1〜6月、下期は7〜12月。年商は1〜12月の合計です。薄い棒は期間の一部のみを集計しています。';

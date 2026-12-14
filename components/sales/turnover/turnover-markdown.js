function date(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const t=Date.parse(value);
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:null;
}
function after(start,months) {
  const d=new Date(start),m=d.getUTCMonth()+months,y=d.getUTCFullYear();
  return Date.UTC(y,m,Math.min(d.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate()));
}

// Landmark cohorts use only markdowns registered on or before the decision day.
export function analyzeMarkdown(records,evidence,asOf) {
  const now=date(asOf);
  const note='販売先と紐付く台帳商品のうち、各月齢で販売中で、その後1か月を観察できる商品を比較。PriceHistoryで成功を確認できた値下げだけを計上します。他の販売先や手動変更の履歴には欠損があり、値下げが売上を増やしたかはこの集計だけでは判定できません。';
  if(evidence?.status!=='ok'||now===null)return {status:'unavailable',note:'この読取分では、商品と紐付く確認済みの価格変更履歴を取得できませんでした。'};
  const linked=new Set(evidence.linkedIds),events=new Map();
  for(const e of evidence.events??[]){
    const t=date(e.date);
    if(!linked.has(e.id)||t===null||t>now)continue;
    if(!events.has(e.id))events.set(e.id,[]);
    events.get(e.id).push(t);
  }
  const months=Array.from({length:12},(_,i)=>({month:i+1,reduced:{total:0,sold:0},noRecorded:{total:0,sold:0}}));
  let linkedItems=0,usedEvents=0;
  for(const r of records){
    if(!linked.has(r.id)||!['sold','stock','closed'].includes(r.status))continue;
    const start=date(r.saleStartDate),end=date(r.saleEndDate),qty=r.quantity;
    if(start===null||start>now||!Number.isSafeInteger(qty)||qty<=0||
      (r.status!=='stock'&&(end===null||end<start||end>now)))continue;
    linkedItems++;
    const confirmed=(events.get(r.id)??[]).filter(t=>t>=start&&(end===null||t<=end));
    usedEvents+=confirmed.length;
    const first=confirmed.length?Math.min(...confirmed):Infinity;
    for(const m of months){
      const at=after(start,m.month),until=after(start,m.month+1);
      if(until>now||end!==null&&end<=at)break;
      const arm=first<=at?m.reduced:m.noRecorded;
      arm.total+=qty;
      if(r.status==='sold'&&r.channel==='retail'&&end<=until)arm.sold+=qty;
    }
  }
  return {status:'ok',months,linkedItems,events:usedEvents,note};
}

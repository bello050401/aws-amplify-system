export function lotQuantity(name:string,sourceQuantity:string) {
  const title=name.normalize('NFKC'), raw=sourceQuantity.normalize('NFKC').replace(/\s/g,'');
  // A bare "1山" is a lot count, never the number of individual pieces.
  const pattern=/(\d[\d,]*)\s*(点|脚|台|個|枚|本|組|セット|式)\s*(?:まとめて\s*)?(?:一山|山)/g;
  const candidates=[...title.matchAll(pattern),...raw.matchAll(pattern)];
  if(new Set(candidates.map(m=>Number(m[1].replace(/,/g,'')))).size>1)throw Error('一山の数量表記が複数あります。数量を入力してください。');
  const bundle=candidates[0];
  if((/一山|(?:点|脚|台|個|枚|本|組|セット|式)\s*山|\d\s*山/.test(title)||/山$/.test(raw))&&!bundle) throw Error('一山の点数が不明です。数量を入力してください。');
  const match=bundle??raw.match(/^([\d,]+)(台|脚|点|個|枚|本|組|セット|式)$/);
  const quantity=Number(match?.[1].replace(/,/g,''));
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000) throw Error('落札数量を読み取れません。');
  return {quantity,isBundle:!!bundle,unit:match![2]};
}

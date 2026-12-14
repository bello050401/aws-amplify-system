const nullable = new Set(['initialCash','warehouseSpaces','monthlyPurchaseLimit','monthlyMaintenanceLimit',
  'monthlySalesLimit','monthlyFixedRent','monthlyOtherSga','retailFeeRate','retailShipping','maintenancePerUnit',
  'procurementDays','preparationDays','retailSettlementDays','wholesaleSettlementDays','monthlyLossRate']);
const numeric = new Set([...nullable,'targetMonthlySales','targetAnnualSales','normalCostRatio','targetTurnMonths',
  'targetInventory','rentPerTsubo','chairsPerTsubo','wholesaleCostRatio','months','minBandSamples',
  'wholesaleTransport','wholesaleFeeRate','newSaleMultiplier','purchaseLimitMultiplier']);
const positive = new Set(['normalCostRatio','targetTurnMonths','chairsPerTsubo','wholesaleCostRatio']);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null && typeof x==='object' && !Array.isArray(x);
const amount=(x:unknown):x is number=>typeof x==='number' && Number.isFinite(x) && x>=0 && x<=1e12;
const categoryNames=new Set(['ダイニングチェア','スツール','ワゴン','テーブル（分解保管）','デスク（分解保管）',
  'パーソナルチェア','オットマン','ベンチ','照明','ミラー','サイドテーブル','ソファ','収納家具',
  'テレビボード','サイドボード','ベッド・マットレス','小物']);

export function validTurnoverOverrides(values:unknown):values is Record<string,unknown> {
  if (!obj(values)) return false;
  return Object.entries(values).every(([key,v])=>{
    if (key==='storageMode') return v==='fixed'||v==='variable';
    if (key==='recoverySource') return v==='observed'||v==='assumed';
    if (key==='categories') return obj(v) && Object.entries(v).every(([category,row])=>
      categoryNames.has(category) && obj(row) && Object.keys(row).length===2 &&
      (category==='小物' && row.space===null || amount(row.space) && row.space>0) &&
      (row.monthlyOverride===null || amount(row.monthlyOverride)) &&
      (row.space!==null || row.monthlyOverride!==null));
    if (!numeric.has(key)) return false;
    if (v===null) return nullable.has(key);
    if (!amount(v) || positive.has(key) && v===0) return false;
    if (key==='months') return Number.isInteger(v) && v>=1 && v<=36;
    if (key==='minBandSamples') return Number.isInteger(v) && v>=2;
    if (key==='retailFeeRate'||key==='wholesaleFeeRate'||key==='monthlyLossRate') return v<=1;
    if (key.endsWith('Days')) return Number.isInteger(v) && v<=3650;
    return true;
  });
}

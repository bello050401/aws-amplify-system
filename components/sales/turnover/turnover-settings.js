import {esc} from './turnover-charts.js';
// The factor converts the stored fraction to percentage points for editing.
const fields=[
 ['目標と計算期間',[
  ['targetMonthlySales','目標月商','円'],['targetAnnualSales','目標年商','円'],['normalCostRatio','通常販売の基準原価率','%'],['targetTurnMonths','目標在庫回転期間','か月'],['targetInventory','目標平均在庫原価','円'],['months','試算期間','か月'],['minBandSamples','価格帯を分ける最低標本数','件']]],
 ['資金・倉庫・処理能力',[
  ['initialCash','開始時の仕入れ可能資金','円'],['warehouseSpaces','倉庫容量','椅子換算'],['monthlyPurchaseLimit','月間仕入れ能力','点'],['monthlyMaintenanceLimit','月間整備能力','点'],['monthlySalesLimit','月間販売能力','点'],['rentPerTsubo','月額保管費','円／坪'],['chairsPerTsubo','1坪あたりの椅子','脚'],['monthlyFixedRent','固定の倉庫賃料','円／月'],['monthlyOtherSga','その他販管費（倉庫賃料・別計上費用を除く）','円／月']]],
 ['仕入れ・出品・入金までの日数',[
  ['procurementDays','次の商品を仕入れるまで','日'],['preparationDays','仕入れから販売開始まで','日'],
  ['retailSettlementDays','通常販売から入金まで','日'],['wholesaleSettlementDays','業販から入金まで','日']]],
 ['取引費用と感度条件',[
  ['wholesaleCostRatio','業者間販売の原価率','%'],['wholesaleFeeRate','業者間販売手数料率','%'],['wholesaleTransport','業者間搬送費','円／点'],['retailFeeRate','通常販売手数料率の補完値','%'],['retailShipping','通常配送費の補完値','円／点'],['maintenancePerUnit','整備費の補完値','円／点'],['monthlyLossRate','在庫の月間処分損発生率','%'],['newSaleMultiplier','新規仕入れの販売確率倍率','倍'],['purchaseLimitMultiplier','仕入れ能力倍率','倍']]]
];
const opt=(v,label,cur)=>'<option value="'+v+'"'+(v===cur?' selected':'')+'>'+label+'</option>';
function input(k,v,unit){
 const percent=unit==='%',value=Number.isFinite(v)?+(percent?v*100:v).toFixed(6):'';
 const min=['normalCostRatio','wholesaleCostRatio','targetTurnMonths','chairsPerTsubo'].includes(k)?'0.0001':k==='months'?'1':k==='minBandSamples'?'2':'0';
 const max=k==='months'?'36':k.endsWith('Days')?'3650':['retailFeeRate','wholesaleFeeRate','monthlyLossRate'].includes(k)?'100':'1000000000000';
 const step=k.endsWith('Days')||['months','minBandSamples'].includes(k)?'1':'any';
 const optional=['initialCash','warehouseSpaces','monthlyPurchaseLimit','monthlyMaintenanceLimit','monthlySalesLimit',
   'monthlyFixedRent','monthlyOtherSga','retailFeeRate','retailShipping','maintenancePerUnit',
   'procurementDays','preparationDays','retailSettlementDays','wholesaleSettlementDays','monthlyLossRate'];
 return '<input type="number" min="'+min+'" max="'+max+'" step="'+step+'" name="'+esc(k)+'" value="'+value+'" data-scale="'+(percent?100:1)+'"'+(optional.includes(k)?'':' required')+'>';
}
export function showSettings(host,values,specs){
 host.innerHTML=fields.map(([title,group])=>'<section class="setting-group"><h3>'+esc(title)+'</h3><div class="fields">'+
 group.map(([k,label,unit])=>'<label>'+esc(label)+'（'+esc(unit)+'）'+input(k,values[k],unit)+'</label>').join('')+
 (title.startsWith('資金')?'<label>営業利益に計上する保管費<select name="storageMode">'+opt('fixed','月額固定賃料',values.storageMode||'fixed')+opt('variable','商品別配賦額の合計',values.storageMode||'fixed')+'</select></label>':'')+
 (group.some(([key])=>key==='wholesaleTransport')?'<label>業販価格の根拠<select name="recoverySource">'+opt('observed','原価と照合できる業販実績を優先',values.recoverySource||'observed')+opt('assumed','指定した業販原価率・手数料・搬送費',values.recoverySource||'observed')+'</select></label>':'')+'</div></section>').join('')+
 '<section class="setting-group"><h3>カテゴリー別の保管スペース</h3><p>椅子1脚分を1とします。個別月額を入力したカテゴリーにはその金額を使います。</p><div class="scroll"><table><thead><tr><th>カテゴリー</th><th>スペース係数</th><th>個別月額（円／点）</th></tr></thead><tbody>'+
 specs.map((spec,index)=>{const row=values.categories?.[spec.name]||spec;return '<tr><th scope="row">'+esc(spec.name)+'</th><td><input aria-label="'+esc(spec.name)+'のスペース係数" type="number" min=".0001" step="any" name="s'+index+'" value="'+(Number.isFinite(row.space)?row.space:'')+'"></td><td><input aria-label="'+esc(spec.name)+'の個別月額" type="number" min="0" step="any" name="p'+index+'" value="'+(Number.isFinite(row.monthlyOverride)?row.monthlyOverride:'')+'"></td></tr>';}).join('')+'</tbody></table></div></section>';
}
export function readSettings(form,defaults,specs){
 const result={},num=e=>e.value.trim()===''?null:Number(e.value)/Number(e.dataset.scale||1);
 for(const [,group] of fields)for(const [key] of group){
   const el=form.elements.namedItem(key),v=num(el),base=defaults[key];
   const displayedBase=Number.isFinite(base)?Number((base*Number(el.dataset.scale||1)).toFixed(6)):null;
   if(v===null ? base!=null : Number(el.value)!==displayedBase)result[key]=v;
 }
 const mode=form.elements.namedItem('storageMode').value;if(mode!==(defaults.storageMode||'fixed'))result.storageMode=mode;
 const recovery=form.elements.namedItem('recoverySource').value;if(recovery!==(defaults.recoverySource||'observed'))result.recoverySource=recovery;
 const cats={};
 specs.forEach((s,i)=>{const prior=defaults.categories?.[s.name]||s,space=num(form.elements.namedItem('s'+i)),monthlyOverride=num(form.elements.namedItem('p'+i));
 if(space!==prior.space||monthlyOverride!==prior.monthlyOverride)cats[s.name]={space,monthlyOverride};});
 if(Object.keys(cats).length)result.categories=cats;
 return result;
}

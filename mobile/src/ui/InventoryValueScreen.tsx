import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import Svg,{Circle,Text as SvgText} from 'react-native-svg';
import {donutSegments,type InventoryValue,type InventoryValueView} from '../../../lib/inventory/inventoryValue';
import {inventoryMonthOptions} from '../../../lib/inventory/inventoryValueCalendar';
import {formatJstDateTime} from '../../../lib/inventory/sales';
import {workflowComparison,type WorkflowComparison,type WorkflowMetric} from '../../../lib/inventory/analysisUi/workflowComparison';
import {signedChange,formatPercentagePointDelta} from '../../../lib/inventory/analysisUi/comparison';

const yen=(n:number)=>'¥'+n.toLocaleString('ja-JP');
const countLabel=(quantity:number|null|undefined,skuCount:number|null|undefined)=>`${quantity==null?'—':quantity.toLocaleString('ja-JP')}点・${skuCount==null?'—':skuCount.toLocaleString('ja-JP')} SKU`;
const countChange=(quantity:number|null,skuCount:number|null)=>`${signedChange(quantity,n=>n.toLocaleString('ja-JP')+'点')}・${signedChange(skuCount,n=>n.toLocaleString('ja-JP')+' SKU')}`;
function CountLine({children}:{children:React.ReactNode}) {
  return <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={s.quantity}>{children}</Text>;
}
function WorkflowRing({value:v,metric}:{value:InventoryValue;metric:WorkflowMetric}) {
  const amount=metric==='amount',unknown=amount&&v.count>0&&v.unpricedCount>=v.count;
  const display=(n:number)=>amount?yen(n):n.toLocaleString('ja-JP')+'点';
  return <View style={s.ring}><Svg width="100%" height="100%" viewBox="0 0 120 120" accessibilityLabel={(amount?'在庫金額':'在庫数量')+'・円グラフ'} accessibilityRole="image">
    <Circle cx={60} cy={60} r={45} fill="none" stroke="#eef1ef" strokeWidth={16}/>
    {donutSegments(v.groups,metric).map(g=><Circle key={g.key} cx={60} cy={60} r={45} fill="none" stroke={g.color} strokeWidth={16} strokeDasharray={[g.length/100*2*Math.PI*45,(100-g.length)/100*2*Math.PI*45]} strokeDashoffset={-g.offset/100*2*Math.PI*45} rotation={-90} origin="60,60"/>)}
    <SvgText x={60} y={56} textAnchor="middle" fill="#66736d" fontSize={5}>{amount?'在庫金額':'在庫数量'}</SvgText>
    <SvgText x={60} y={68} textAnchor="middle" fill="#264e47" fontSize={amount?8:11} fontWeight="600">{unknown?'—':display(amount?v.total:v.quantity)}</SvgText>
  </Svg></View>;
}
function Breakdown({value:v,metric,comparison}:{value:InventoryValue;metric:WorkflowMetric;comparison?:WorkflowComparison}) {
  const amount=metric==='amount',total=amount?v.total:v.quantity;
  const unknown=amount && v.count>0 && v.unpricedCount>=v.count;
  const title=amount?'作業状況別の在庫金額':'作業状況別の在庫数量';
  const display=(n:number)=>amount?yen(n):n.toLocaleString('ja-JP')+'点';
  if(comparison?.prior) {
    const prior=comparison.prior, result=workflowComparison(v,prior,metric);
    const cell=(value:number|null)=>value===null?'—':display(value);
    const percent=(value:number|null)=>value===null?'未確認':value.toFixed(1)+'%';
    return <View style={s.card} accessibilityLabel={title+'の比較'}>
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      <View style={s.pair}>{([{label:'過去',value:prior},{label:'現在',value:v}] as const).map(period=><View key={period.label} style={s.period}>
        <Text style={s.label}>{period.label}</Text><Text style={s.date}>{formatJstDateTime(period.value.asOf)} JST</Text>
        <WorkflowRing value={period.value} metric={metric}/>
      </View>)}</View>
      {!result.compatible?<Text accessibilityRole="alert" style={s.note}>この日の記録は旧基準の在庫金額です。対象範囲が異なるため現在値と比較できません。</Text>:<Text style={s.note}>合計の増減 {signedChange(result.change,display)}</Text>}
      <View style={s.pair}>{['過去','現在','増減'].map(label=><Text key={label} style={[s.cell,s.date]}>{label}</Text>)}</View>
      {result.rows.map(row=><View key={row.key} style={s.comparisonRow}>
        <View style={s.rowLabel}><View style={[s.dot,{backgroundColor:row.color}]}/><Text style={s.label}>{row.label}</Text></View>
        <View style={s.pair}>{(['prior','current'] as const).map(period=><View key={period} style={s.cell}><Text numberOfLines={1} adjustsFontSizeToFit style={s.comparisonValue}>{cell(row[period].value)}</Text><CountLine>{countLabel(row[period].quantity,row[period].skuCount)}</CountLine><Text style={s.date}>{percent(row[period].percent)}</Text></View>)}<View style={s.cell}><Text numberOfLines={1} adjustsFontSizeToFit style={s.comparisonValue}>{signedChange(row.change,display)}</Text><CountLine>{countChange(row.quantityChange,row.skuChange)}</CountLine><Text style={s.date}>{formatPercentagePointDelta(row.points)}</Text></View></View>
      </View>)}
      {amount&&(v.unpricedCount>0||prior.unpricedCount>0)&&<Text style={s.note}>確認できた原価で比較しています。原価未登録：過去 {prior.unpricedCount}件・現在 {v.unpricedCount}件。</Text>}
      <Text style={s.note}>区分をまたぐSKUは各区分に含みます。総SKUは重複を除いて数えます。</Text><Text style={s.note}>カテゴリ別と同じ {comparison.day.replace(/-/g,'/')} の記録です。増減は現在−過去、ptは構成比の差です。</Text>
    </View>;
  }
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{title}</Text>
    {comparison&&<Text accessibilityRole="alert" style={s.note}>{comparison.day.replace(/-/g,'/')}：{comparison.status==='loading'?'過去の在庫を読み込み中…':comparison.status==='missing'?'この日の在庫データはありません。':comparison.status==='expired'?'この集計版は参照期限を過ぎました。':'過去の集計を取得できませんでした。'} 増減は表示していません。</Text>}
    <WorkflowRing value={v} metric={metric}/>
    <View>{v.groups.map((g,i)=><View key={g.key} style={[s.row,i===v.groups.length-1&&{borderBottomWidth:0}]}>
      <View style={[s.dot,{backgroundColor:g.color}]}/>
      <View style={{flex:1}}><Text style={s.label}>{g.label}</Text></View>
      <View style={{alignItems:'flex-end',flexShrink:1}}><Text numberOfLines={1} adjustsFontSizeToFit style={s.amount}>{unknown ? '—' : display(g[metric])}</Text><CountLine>{countLabel(g.quantity,g.skuCount)}</CountLine><Text style={s.date}>{unknown ? '—' : (total?(g[metric]/total*100).toFixed(1):'0.0')+'%'}</Text></View>
    </View>)}</View>
    <Text style={s.note}>区分をまたぐSKUは各区分に含みます。総SKUは重複を除いて数えます。</Text>
  </View>;
}
export function InventoryValueScreen({load,offline,month,setMonth,analysis,analysisView,comparison,header}:{header?:React.ReactNode;load:(month?:string)=>Promise<InventoryValueView>;offline:boolean;month?:string;setMonth:(month?:string)=>void;analysis?:React.ReactNode;analysisView?:InventoryValueView;comparison?:WorkflowComparison}) {
  const [data,setData]=useState<InventoryValueView|null>(null),[retry,setRetry]=useState(0);
  useEffect(()=>{let active=true;setData(null);if(offline)return()=>{active=false;};void load(month).then(v=>{if(active)setData(v);}).catch(()=>{if(active)setData({status:'error'});});return()=>{active=false;};},[load,offline,retry,month]);
  const view=analysisView ?? data;
  const v=view?.status==='ok'?view.value:null;
  return <ScrollView contentContainerStyle={s.body}>
    {header}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{[undefined,...inventoryMonthOptions()].map(m=><Pressable key={m??'current'} accessibilityRole="button" accessibilityState={{selected:month===m}} onPress={()=>setMonth(m)} style={[s.month,month===m&&s.monthSelected]}><Text style={{color:month===m?'white':'#264e47',fontWeight:'600'}}>{m?m.replace('-','年')+'月末':'現在の在庫'}</Text></Pressable>)}</ScrollView>
    {offline?<Text style={s.note}>通信できる状態で在庫金額を確認してください。</Text>:!view?<ActivityIndicator accessibilityLabel="在庫金額を読み込み中"/>:!v?<View style={s.card}><Text style={s.title}>{view.status==='missing'?'在庫金額はまだ集計されていません':'在庫金額を取得できませんでした'}</Text><Text style={s.note}>在庫が0円という意味ではありません。</Text><Pressable accessibilityRole="button" onPress={()=>setRetry(n=>n+1)} style={s.button}><Text style={s.buttonText}>再読み込み</Text></Pressable></View>:<>
      <View><Text style={s.note}>{v.month?v.month.replace('-','年')+'月末の在庫金額':'集計時点の在庫金額'}</Text><Text style={s.total}>{v.count>0 && v.unpricedCount>=v.count ? '—' : yen(v.total)}</Text><CountLine>{countLabel(v.quantity,v.skuCount)}</CountLine>{!!v.unknownSkuRecords&&<Text style={s.note}>SKU未登録 {v.unknownSkuRecords.toLocaleString('ja-JP')}件はSKU数に含みません。</Text>}<Text style={s.note}>登録済みの購入単価をもとに集計した在庫原価です。</Text><Text style={s.date}>{formatJstDateTime(v.asOf)} 時点 · {v.month?'月末の記録':'12時間ごとに自動集計'}</Text></View>
      {v.version===2&&<Text accessibilityRole="alert" style={s.note}>旧基準で保存された在庫金額です。現在の対象範囲とは異なるため、そのまま比較できません。</Text>}
      {analysis}
      <Breakdown value={v} metric="amount" comparison={comparison}/>
      <InventoryValueDisclosure label="作業状況別の数量を見る">
        <Breakdown value={v} metric="quantity" comparison={comparison}/>
      </InventoryValueDisclosure>
      {v.unpricedCount>0&&<InventoryValueDisclosure label="在庫金額の集計について">
        <Text style={s.note}>購入単価を確認できない在庫記録 {v.unpricedCount.toLocaleString('ja-JP')}件は数量のみ計上しています。</Text>
      </InventoryValueDisclosure>}
    </>}
    {!v && analysis}
  </ScrollView>;
}
function InventoryValueDisclosure({label,children}:{label:string;children:React.ReactNode}) {
  const [expanded,setExpanded] = useState(false);
  return <View>
    <Pressable accessibilityRole="button" aria-expanded={expanded} accessibilityState={{expanded}} onPress={()=>setExpanded(value=>!value)} style={s.button}>
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
    {expanded && children}
  </View>;
}
const s=StyleSheet.create({
  quantity:{fontSize:10,lineHeight:16,fontWeight:'400',color:'#526359',fontVariant:['tabular-nums']},
  ring:{width:'100%',maxWidth:240,aspectRatio:1,alignSelf:'center'},pair:{flexDirection:'row',gap:5},period:{flex:1,minWidth:0,alignItems:'center'},cell:{flex:1,minWidth:0,alignItems:'flex-end',textAlign:'right'},comparisonRow:{borderBottomWidth:1,borderColor:'#edf0ee',paddingVertical:9,gap:5},rowLabel:{flexDirection:'row',gap:8,alignItems:'center'},comparisonValue:{fontSize:12,fontWeight:'700',color:'#263c35',fontVariant:['tabular-nums']},
  body:{padding:18,paddingBottom:36,gap:18,maxWidth:720,width:'100%',alignSelf:'center'},card:{backgroundColor:'white',borderColor:'#e1e7e3',borderWidth:1,borderRadius:16,padding:18,gap:8},
  total:{fontSize:36,fontWeight:'700',color:'#264e47',marginVertical:7,fontVariant:['tabular-nums']},title:{fontSize:17,fontWeight:'700',color:'#263c35'},note:{fontSize:14,lineHeight:22,color:'#64716b'},date:{fontSize:11,lineHeight:18,color:'#7b867f',marginTop:4},row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:11,borderBottomWidth:1,borderColor:'#edf0ee'},dot:{width:10,height:10,borderRadius:5},label:{fontSize:15,color:'#30433a'},amount:{fontSize:19,color:'#263c35',fontWeight:'600',fontVariant:['tabular-nums']},button:{minHeight:44,justifyContent:'center',paddingVertical:8},buttonText:{fontSize:14,lineHeight:21,color:'#285c51',fontWeight:'600'},month:{minHeight:44,paddingHorizontal:16,justifyContent:'center',borderRadius:10,backgroundColor:'#eef2ef'},monthSelected:{backgroundColor:'#264e47'}
});

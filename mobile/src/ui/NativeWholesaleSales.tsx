import React,{useState} from 'react';
import {View,Text,Pressable,StyleSheet} from 'react-native';
import Svg,{Rect,Line,Text as SvgText} from 'react-native-svg';
import {wholesaleBars} from '../../../lib/inventory/analysisUi/wholesaleBars';
import type {WholesaleSummary} from '../../../lib/inventory/analysis/types';

const yen=(n:number|null)=>n===null?'—':n.toLocaleString('ja-JP')+'円';
export function NativeWholesaleSales({summary}:{summary?:WholesaleSummary}) {
  const [index,setIndex]=useState(0);
  const points=summary?.points??[],point=points[Math.min(index,points.length-1)];
  const chart=wholesaleBars(points,660,220);
  const {min,span,y,x}=chart;
  return <View accessibilityLabel="業販売上" style={s.card}>
    <Text accessibilityRole="header" style={s.heading}>業販売上</Text>
    <Text style={s.note}>リステージ・トレファク業者間・バッタヤ・その他の業者。上で選択した売上期間の販売終了日で集計しています。</Text>
    {!summary ? <Text style={s.note}>業販の集計は更新待ちです。</Text> : <>
      <View style={s.totals}>{[['売上（手数料控除後）',yen(summary.sales)],['原価',yen(summary.cost)],['粗利',yen(summary.profit)],['原価率',summary.costRate===null?'—':summary.costRate.toFixed(1)+'%']].map(([label,value])=><View key={label} style={s.tile}><Text style={s.note}>{label}</Text><Text style={s.value}>{value}</Text></View>)}</View>
      <Text style={s.note}>{summary.records}件 · 登録された販売手数料を控除。原価は登録購入金額の合計です。</Text>
      <View accessibilityLabel="販売先別の業販売上" style={{gap:12}}>
        <Text accessibilityRole="header" style={s.heading}>販売先別の業販売上</Text>
        {[...summary.markets,{label:'合計',...summary}].map(row=><View key={row.label} style={{borderTopWidth:1,borderColor:'#e0e8e2',paddingTop:8,gap:5}}>
          <Text accessibilityRole="header" style={s.heading}>{row.label}</Text>
          {[['売上（手数料控除後）',yen(row.sales)],['原価',yen(row.cost)],['粗利',yen(row.profit)],['原価率',row.costRate===null?'—':row.costRate.toFixed(1)+'%']].map(([label,value])=><View key={label} style={{flexDirection:'row',justifyContent:'space-between',gap:8}}><Text style={s.note}>{label}</Text><Text style={[s.note,{fontWeight:'700',fontVariant:['tabular-nums']}]}>{value}</Text></View>)}
        </View>)}
      </View>
      {(summary.unknownSales>0||summary.unknownCost>0)&&<Text style={s.note}>売上・手数料未確認 {summary.unknownSales}件 · 原価未登録 {summary.unknownCost}件。未確認の金額と、それを使う粗利・原価率は「—」で表示します。</Text>}
      {summary.records===0 ? <Text style={s.note}>この期間の業販売上はありません。</Text> : <>
        <Text accessibilityRole="header" style={s.heading}>売上・原価の推移（日別）</Text>
        <Text style={s.note}><Text style={{color:'#245e50'}}>● 売上（手数料控除後）</Text>　<Text style={{color:'#b16b35'}}>● 原価</Text></Text>
        <Svg width="100%" height={210} viewBox="0 0 660 220" accessibilityRole="image" accessibilityLabel="選択期間の業販売上と原価の日別棒グラフ（同じ円軸）">
          {[0,.5,1].map(f=>{const n=min+span*f;return <React.Fragment key={f}><Line x1={55} x2={635} y1={y(n)} y2={y(n)} stroke="#e2e9e4"/><SvgText x={50} y={y(n)+4} textAnchor="end" fontSize={11} fill="#526359">{Math.round(n).toLocaleString('ja-JP')}</SvgText></React.Fragment>;})}
          <Line x1={chart.left} x2={660-chart.right} y1={chart.baseline} y2={chart.baseline} stroke="#526359"/>
          {points.map((p,i)=><React.Fragment key={p.date}>{(['sales','cost'] as const).map(key=>{
            const bar=chart.bar(i,key),color=key==='sales'?'#245e50':'#b16b35';
            return bar ? bar.amount===0 ? <Line key={key} x1={bar.x} x2={bar.x+bar.width} y1={chart.baseline} y2={chart.baseline} stroke={color} strokeWidth={2}/> : <Rect key={key} x={bar.x} y={bar.y} width={bar.width} height={bar.height} fill={color}/> : <SvgText key={key} x={x(i)+(key==='sales'?-chart.barWidth/2:chart.barWidth/2)} y={chart.baseline-5} textAnchor="middle" fontSize={10} fill={color}>?</SvgText>;
          })}</React.Fragment>)}
          <SvgText x={55} y={215} fontSize={12} fill="#526359">{points[0]?.date}</SvgText><SvgText x={635} y={215} fontSize={12} fill="#526359" textAnchor="end">{points[points.length-1]?.date}</SvgText>
        </Svg>
        {point&&<><Text accessibilityLiveRegion="polite" style={s.note}>{point.date} · 売上 {yen(point.sales)} · 原価 {yen(point.cost)}</Text><View style={s.controls}>{[['前の日',-1],['次の日',1]].map(([label,delta])=><Pressable key={label} accessibilityRole="button" accessibilityLabel={String(label)} disabled={index+Number(delta)<0||index+Number(delta)>=points.length} onPress={()=>setIndex(i=>i+Number(delta))} style={s.button}><Text style={s.note}>{label}</Text></Pressable>)}</View></>}
        <Text style={s.note}>売上と原価は共通の円軸です。売上のない日は0円の線、未確認は「?」で表示します。</Text>
      </>}
    </>}
  </View>;
}
const s=StyleSheet.create({card:{borderRadius:15,borderWidth:1,borderColor:'#e0e8e2',backgroundColor:'white',padding:12,gap:10,minWidth:0},heading:{fontSize:16,fontWeight:'700',color:'#263c35'},note:{fontSize:13,lineHeight:20,color:'#526359'},totals:{flexDirection:'row',flexWrap:'wrap',gap:12},tile:{width:'46%',gap:5},value:{fontSize:20,fontWeight:'700',fontVariant:['tabular-nums'],color:'#214d41'},controls:{flexDirection:'row',gap:12},button:{minHeight:44,minWidth:75,justifyContent:'center',alignItems:'center',borderRadius:8,borderWidth:1,borderColor:'#dbe6de'}});

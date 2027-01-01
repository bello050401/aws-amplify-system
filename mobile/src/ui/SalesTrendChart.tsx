import React, { useState } from "react";
import {barAmount,barDetail,barYear,type SalesBar} from "../../../lib/inventory/salesBars";
import {useSalesTrend} from "../../../lib/inventory/useSalesTrend";
import { Platform, ScrollView, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";
import {type TrendPoint as SalesTrendPoint,trendInventoryLabel as inventoryTrendLabel,periodLabel,axisLabel,dotSize} from "../../../lib/inventory/salesTrendPeriods";
import { salesChart } from "../../../lib/inventory/salesChart";

const yen = (value: number) => `¥${Math.round(value).toLocaleString("ja-JP")}`;
export function SalesTrendChart({ points }: { points: SalesTrendPoint[] }) {
  const [width,setWidth]=useState(326);
  const [active, setActive] = useState<number | null>(null);
  const height = 180;
  const chart = salesChart(points, width, height);
  const radius=dotSize(points.length,chart.plotWidth);
  const selected = points[active ?? points.length - 1] ?? points[points.length-1];
  const pointLabel = (point: SalesTrendPoint) => `${periodLabel(point)}\n${point.status === "ok" ? `売上高 ${yen(point.totalSales)}　粗利益 ${yen(point.totalGrossProfit)}` : point.status === "missing" ? "未集計" : "取得エラー"}\n${inventoryTrendLabel(point)}`;
  return <View onLayout={event => setWidth(Math.max(200, event.nativeEvent.layout.width))}>
    <View style={s.legend}><View style={s.key}><View style={[s.line,{backgroundColor:"#111827"}]}/><Text style={s.label}>売上高</Text></View><View style={s.key}><View style={[s.line,{backgroundColor:"#10b981"}]}/><Text style={s.label}>粗利益</Text></View><View style={s.key}><View style={[s.line,{backgroundColor:"#d97706"}]}/><Text style={s.label}>在庫金額（右軸・円）</Text></View><View style={s.key}><View style={[s.line,{backgroundColor:"#2563eb"}]}/><Text style={s.label}>販売中（右軸・円）</Text></View></View>
    <View style={{height,width}}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} accessibilityLabel={(points[0]?.average?"月平均":"直近"+points.length+"ヶ月")+"の売上高・粗利益・在庫金額の折れ線グラフ"}>
        <SvgText x={chart.padding.left} y={12} fill="#6b7280" fontSize={8}>売上・粗利益（円）</SvgText>
        <SvgText x={width-2} y={12} textAnchor="end" fill="#b45309" fontSize={8}>在庫金額（右軸・円）</SvgText>
        {[0,.5,1].map(ratio=><SvgText key={ratio} x={width-2} y={chart.inventoryYFor(chart.inventoryMax*ratio)+3} textAnchor="end" fill="#b45309" fontSize={8}>{Math.round(chart.inventoryMax*ratio).toLocaleString('ja-JP')}</SvgText>)}
        <Path d={chart.inventoryPath} fill="none" stroke="#d97706" strokeWidth={2}/>
        <Path d={chart.sellingPath} fill="none" stroke="#2563eb" strokeWidth={2}/>
        <Line x1={chart.padding.left} x2={width-chart.padding.right} y1={chart.yFor(0)} y2={chart.yFor(0)} stroke="#e5e7eb"/>
        <Path d={chart.salesPath} fill="none" stroke="#111827" strokeWidth={2}/>
        <Path d={chart.profitPath} fill="none" stroke="#10b981" strokeWidth={2}/>
        {points.map((point,index)=><React.Fragment key={`${point.year}-${point.month}`}>
          {point.inventory?.status === 'ok' && point.inventory.total !== undefined && <Circle cx={chart.xFor(index)} cy={chart.inventoryYFor(point.inventory.total)} r={radius} fill="#d97706"/>}
          {point.inventory?.status==='ok'&&point.inventory.selling!==undefined&&<Circle cx={chart.xFor(index)} cy={chart.inventoryYFor(point.inventory.selling)} r={radius} fill="#2563eb"/>}
          <SvgText x={chart.xFor(index)} y={height-5} textAnchor={index===0?"start":"middle"} fill="#6b7280" fontSize={10}>{axisLabel(point,index,points.length,chart.plotWidth)}</SvgText>
          {point.status === "ok" ? <><Circle cx={chart.xFor(index)} cy={chart.yFor(point.totalSales)} r={radius} fill="#111827"/><Circle cx={chart.xFor(index)} cy={chart.yFor(point.totalGrossProfit)} r={radius} fill="#10b981"/></> : <Circle cx={chart.xFor(index)} cy={chart.yFor(0)} r={radius} fill="white" stroke={point.status === "error" ? "#dc2626" : "#9ca3af"} strokeWidth={1.5}/>}
        </React.Fragment>)}
        {active !== null && <Line x1={chart.xFor(active)} x2={chart.xFor(active)} y1={chart.padding.top} y2={height-chart.padding.bottom} stroke="#9ca3af" strokeDasharray="3 3"/>}
      </Svg>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {points.map((point,index)=>{
          const left = index === 0 ? 0 : (chart.xFor(index-1)+chart.xFor(index))/2;
          const right = index === points.length-1 ? width : (chart.xFor(index)+chart.xFor(index+1))/2;
          return <Pressable key={`${point.year}-${point.month}`} accessibilityRole="button" accessibilityLabel={pointLabel(point)} onPress={()=>setActive(index)} onHoverIn={()=>setActive(index)} onFocus={()=>setActive(index)} style={{position:"absolute",left,width:right-left,top:0,bottom:0}}/>;
        })}
      </View>
    </View>

    {selected?<View style={s.readout} accessibilityLiveRegion="polite">
      <Text style={{fontSize:14,fontWeight:"700",color:"#164d43"}}>{periodLabel(selected)}</Text>
      {selected.status==="ok"?[["売上高",yen(selected.totalSales)],["粗利益",yen(selected.totalGrossProfit)]].map(([label,value])=>
        <View key={label} style={s.lineItem}><Text style={s.metric}>{label}</Text><Text style={s.money}>{value}</Text></View>
      ):<Text>{selected.status==="missing"?"未集計":"取得エラー"}</Text>}
      {inventoryTrendLabel(selected).split(" / ").map(part=>{
        const pos=part.indexOf(" ");
        return pos<0?<Text key={part}>{part}</Text>:<View key={part} style={s.lineItem}><Text style={s.metric}>{part.slice(0,pos)}</Text><Text style={s.money}>{part.slice(pos+1)}</Text></View>;
      })}
    </View>:<Text>データなし</Text>}
  </View>;
}
const s=StyleSheet.create({legend:{flexDirection:"row",flexWrap:"wrap",gap:12,marginBottom:8},key:{flexDirection:"row",alignItems:"center",gap:5},line:{width:16,height:2},label:{fontSize:12,color:"#4b5563"},readout:{gap:6,padding:12,backgroundColor:"#f1f6f4",borderRadius:12,marginTop:6},lineItem:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:4},metric:{fontSize:13,color:"#49615c"},money:{fontSize:15,fontWeight:"600",fontVariant:["tabular-nums"],textAlign:"right",color:"#173b32"}});
export function SalesTrendPanel({initial,read}:{initial:Parameters<typeof useSalesTrend>[0];read:Parameters<typeof useSalesTrend>[1]}){
  const t=useSalesTrend(initial,read);
  return <View style={{gap:8}}>
    <Text style={{fontSize:14,fontWeight:"700"}}>直近{t.years}年の推移{t.interval!==1?'（月平均）':''}</Text>
    <View style={{flexDirection:"row",gap:10}}>
      <TrendSelect label="表示期間" options={t.choices} value={t.years} change={t.select} disabled={t.busy}/>
      <TrendSelect label="集計単位" options={t.intervals} value={t.interval} change={t.setIntervalMonths}/>
    </View>
    <Text style={s.label} accessibilityLiveRegion="polite">{t.range}</Text>
    <SalesTrendChart key={t.years+'-'+t.interval} points={t.points}/>
    {initial.salesBars?.years.length ? <>
      <BarChart title="半年ごとの売上高" bars={initial.salesBars.halves}/>
      <BarChart title="年商" bars={initial.salesBars.years}/>
    </> : <Text style={s.label}>半年ごとの売上高・年商は集計データがありません。</Text>}
  </View>;
}

function TrendSelect({label,options,value,change,disabled=false}:{
  label:string;options:{n:number;text:string}[];value:number;change:(n:number)=>void;disabled?:boolean
}){
  const [open,setOpen]=useState(false);
  return <View style={{flex:1,gap:4}}>
    <Text style={s.label}>{label}</Text>
    {Platform.OS==='web'?
      <select aria-label={label} value={value} disabled={disabled} onChange={e=>change(Number(e.target.value))}
        style={{minHeight:44,width:'100%',background:'#edf2ef',border:'1px solid #d5dfdc',borderRadius:8,color:'#214b43',fontWeight:600,fontSize:16,paddingInline:10}}>
        {options.map(o=><option key={o.n} value={o.n}>{o.text}</option>)}
      </select>:
      <>
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded:open,disabled}}
          disabled={disabled} onPress={()=>setOpen(v=>!v)}
          style={{minHeight:44,backgroundColor:'#edf2ef',borderRadius:8,justifyContent:'center',paddingHorizontal:10}}>
          <Text style={{color:'#214b43',fontWeight:'600'}}>{options.find(o=>o.n===value)?.text}　▾</Text>
        </Pressable>
        {open&&<ScrollView nestedScrollEnabled style={{maxHeight:220,borderWidth:1,borderColor:'#d5dfdc',borderRadius:8}}>
          {options.map(o=><Pressable key={o.n} accessibilityRole="button" accessibilityState={{selected:o.n===value}}
            onPress={()=>{setOpen(false);change(o.n);}} style={{padding:12,minHeight:44,backgroundColor:o.n===value?'#edf2ef':'white'}}>
            <Text>{o.text}</Text>
          </Pressable>)}
        </ScrollView>}
      </>}
  </View>;
}

function BarChart({title,bars}:{title:string;bars:SalesBar[]}){
  const [active,setActive]=useState(bars.length-1);
  const [width,setWidth]=useState(300);
  const high=Math.max(1,...bars.map(b=>b.total));
  const selected=bars[active]??bars[bars.length-1];
  const step=width/bars.length;
  return <View accessibilityLabel={title} style={{marginTop:12,gap:8}} onLayout={e=>setWidth(e.nativeEvent.layout.width)}>
    <View style={{flexDirection:'row',justifyContent:'space-between'}}>
      <Text style={{fontWeight:'700',fontSize:14}}>{title}</Text><Text style={s.label}>万円</Text>
    </View>
    <View style={{height:172,flexDirection:'row'}}>
      {[0,1,2,3].map(i=><View key={i} pointerEvents="none" style={{position:'absolute',left:0,right:0,bottom:24+i*42,borderTopWidth:1,borderTopColor:'#edf2ef'}}/>)}
      {bars.map((b,i)=><Pressable key={b.year+'-'+b.half} accessibilityRole="button" accessibilityLabel={barDetail(b)}
        accessibilityState={{selected:b===selected}} onPress={()=>setActive(i)} onHoverIn={()=>setActive(i)} onFocus={()=>setActive(i)}
        style={{flex:1,minWidth:0,alignItems:'center',justifyContent:'flex-end'}}>
        {step>=34&&<Text numberOfLines={1} adjustsFontSizeToFit style={{fontSize:10,fontWeight:'600',marginBottom:4}}>{barAmount(b)}</Text>}
        <View style={{width:'60%',maxWidth:80,height:Math.max(b.total?2:0,126*b.total/high),borderTopLeftRadius:3,borderTopRightRadius:3,
          backgroundColor:b.half?'#28655a':'#315b92',opacity:b.incomplete?0.5:1}}/>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{height:24,paddingTop:4,fontWeight:b===selected?'700':'400',fontSize:step<28?9:11}}>{step>46?'20':''}{barYear(b)}</Text>
      </Pressable>)}
    </View>
    <Text accessibilityLiveRegion="polite" style={{fontSize:12,fontWeight:'600',textAlign:'right',padding:8,backgroundColor:'#f4f7f6',borderRadius:6}}>{barDetail(selected)}</Text>
  </View>;
}

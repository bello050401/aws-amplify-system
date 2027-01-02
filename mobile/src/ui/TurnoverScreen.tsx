import React,{useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import Svg,{Circle} from 'react-native-svg';
import {currentKey,distribution,fmt,money,metrics,pct,period,type Metric} from '../../../lib/inventory/turnover/monthly';
import {useMonthly,type LoadMonth} from '../../../lib/inventory/turnover/useMonthly';

export interface TurnoverScreenProps {header?:React.ReactNode;load:LoadMonth;offline:boolean;openDetails?:()=>Promise<void>}
function Button({text,selected,disabled=false,press}:{text:string;selected:boolean;disabled?:boolean;press:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={press} style={[s.button,selected&&s.active,disabled&&{opacity:0.25}]}><Text style={[s.caption,selected&&{color:'white'}]}>{text}</Text></Pressable>;
}
export function TurnoverScreen({load,offline,header}:TurnoverScreenProps){
 const m=useMonthly(load,currentKey(),offline);
 const d=m.data,t=d?.totals;
 const [detail,setDetail]=useState(false);
 const dist=d?distribution(d,m.metric):null;
 let offset=0;
 return <ScrollView style={{flex:1,backgroundColor:'white'}} contentContainerStyle={{paddingBottom:90}}>
  {header}
  <View style={{width:'100%',maxWidth:860,alignSelf:'center',padding:14,gap:14}}>
   <Text style={s.heading}>在庫回転・収益分析</Text>
   <ScrollView horizontal showsHorizontalScrollIndicator={false}>{m.years.map(y=><Button key={y} text={y+'年'} selected={m.year===y} press={()=>m.switchYear(y)}/>)}</ScrollView>
   <View style={[s.row,{flexWrap:'wrap'}]}>
    <Button text="今月の販売速報" press={()=>m.select(m.current)} selected={m.month===m.current&&!m.flash}/>
    {m.saved===undefined&&!m.failed&&<Text style={s.caption}>月末速報を確認中…</Text>}
    {m.saved?.map(f=><Button key={f.month} selected={m.flash===f} text={f.date.slice(m.saved?.length===1?5:0).replaceAll('-','/')+' 速報予測'} press={()=>m.toggle(f.month)}/>)}
    {m.saved===null&&<Button text="月末速報を再読み込み" selected={false} press={m.retry}/>}
    {m.saved?.length===0&&<Text style={s.caption}>未確定の月末速報なし</Text>}
   </View>
   <View style={[s.row,{flexWrap:'wrap'}]}>{m.months.map((key,i)=><View key={key} style={{width:'16.66%'}}><Button text={i+1+'月'} selected={m.month===key} disabled={key>m.current||key<m.first} press={()=>m.select(key)}/></View>)}</View>
   {offline?<Text>オンラインでご確認ください。</Text>:m.failed?<Button text="再読み込み" selected press={m.retry}/>:!d||!dist||!t?<ActivityIndicator/>:<>
    {m.flash&&<View style={[s.card,{backgroundColor:'#fffbeb',borderColor:'#fde68a'}]}>
     <Text style={s.heading}>{m.flash.month.replace('-','年')}月の営業利益速報（未確定）</Text>
     <Text style={s.heading}>中心値　{money(m.flash.profit)}</Text>
     <Text style={s.caption}>予測範囲　{money(m.flash.min)} 〜 {money(m.flash.max)}</Text>
     {Object.entries({'売上高':m.flash.revenue,'粗利':m.flash.gross,'販管費':m.flash.expenses}).map(([k,v])=><View key={k} style={s.row}><Text style={s.caption}>{k}</Text><Text style={s.amount}>{money(v)}</Text></View>)}
     <Text style={s.caption}>保存済みの単月予測です。以下は販売明細の実績です。</Text>
    </View>}
    <View style={s.card}>
     <Text style={s.heading}>{d.month.replace('-','年')}月の在庫回転期間</Text>
     <Text style={s.caption}>{d.current===d.month?d.day+'日までのペース　':''}平均在庫原価 {d.average===null?'—':money(Math.round(d.average))}{d.opening?.estimated||d.closing?.estimated?'（推計含む）':''}</Text>
     <View style={[s.row,{gap:8}]}>
      {([['原価基準',d.costMonths,'売上原価',t.cost],['売上基準',d.salesMonths,'売上高',t.sales]] as const).map(([k,v,l,a],i)=><View key={k} style={{flex:1,padding:10,gap:5,borderRadius:12,backgroundColor:i?'#eff6ff':'#ecfdf5'}}>
       <Text style={s.caption}>{k}</Text><Text style={[s.heading,{fontSize:21,color:i?'#1e40af':'#115e59'}]}>{period(v)}{v!==null?'か月':''}</Text><Text style={s.caption}>{l}</Text><Text style={s.amount}>{money(a)}</Text>
      </View>)}
     </View>
     {d.different&&<Text style={s.warning}>販売明細と保存済みの集計が未一致または未集計です。</Text>}
     {!!(t.missingSales+t.missingCost)&&<Text style={s.warning}>原価未入力 {t.missingCost}件・売上未入力 {t.missingSales}件を0円として集計</Text>}
     <Pressable onPress={()=>setDetail(!detail)}><Text style={s.caption}>{detail?'▾':'▸'} 在庫の内訳・計算方法</Text></Pressable>
     {detail&&<Text style={s.caption}>月初 {d.opening?money(d.opening.total):'未取得'} ／ 月末・現在 {d.closing?money(d.closing.total):'未取得'}。平均在庫原価を売上原価または売上高で割り、当月は経過日数に応じて月換算します。算出できない場合は「—」です。</Text>}
    </View>
    <View style={s.card}>
     <Text style={s.heading}>販売商品のカテゴリ別内訳</Text>
     <View style={[s.row,{backgroundColor:'#f1f5f9',borderRadius:10}]}>{(Object.keys(metrics) as Metric[]).map(k=><View key={k} style={{flex:1}}><Button text={metrics[k]} selected={m.metric===k} press={()=>m.change(k)}/></View>)}</View>
     <View style={s.row}>{[t.count+'点',money(t.sales),money(t.profit)].map((v,i)=><View key={i}><Text style={s.caption}>{['販売点数','売上高','粗利'][i]}</Text><Text style={s.amount}>{v}</Text></View>)}</View>
     {!t.count?<Text>販売実績はありません。</Text>:<>
      <View style={{alignSelf:'center',alignItems:'center',justifyContent:'center',height:180}}>
       <Svg width={180} height={180} viewBox="0 0 180 180">
        <Circle cx={90} cy={90} r={75} stroke="#e2e8f0" strokeWidth={24} fill="none"/>
        {dist.rows.map(r=>{
         if(r[m.metric]<=0)return null;
         const length=150*Math.PI*r[m.metric]/dist.positive,start=offset;offset+=length;
         return <Circle key={r.key} cx={90} cy={90} r={75} rotation={-90} origin="90,90" stroke={r.color} strokeWidth={24} fill="none" strokeDasharray={[length,150*Math.PI-length]} strokeDashoffset={-start}/>;
        })}
       </Svg>
       <View style={{position:'absolute',alignItems:'center'}}><Text style={s.caption}>{dist.negative?'プラス分の合計':metrics[m.metric]}</Text><Text style={s.amount}>{m.metric==='count'?fmt(t.count)+'点':money(dist.positive)}</Text></View>
      </View>
      {dist.negative&&<Text style={s.caption}>マイナス分は円グラフから除外しています。</Text>}
      {dist.rows.map(r=><View key={r.key} style={{borderTopWidth:1,borderColor:'#e2e8f0',paddingTop:10,gap:5}}>
       <View style={s.row}><Text style={s.amount}><Text style={{color:r.color}}>● </Text>{r.label}</Text><Text style={s.caption}>{r.count}点　{r[m.metric]<0?'—':pct(r[m.metric],dist.positive)}</Text></View>
       <View style={s.row}><Text style={s.caption}>売上 {money(r.sales)}</Text><Text style={r.profit<0?s.warning:s.caption}>粗利 {money(r.profit)}（{pct(r.profit,r.sales)}）</Text></View>
      </View>)}
     </>}
     <Text style={s.caption}>販売明細1件を1点とします。分類のない商品は商品名から判定します。</Text>
    </View>
   </>}
  </View>
 </ScrollView>;
}
const s=StyleSheet.create({
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 heading:{fontSize:17,fontWeight:'700',color:'#153e39'},
 caption:{fontSize:12,lineHeight:19,color:'#475569'},
 amount:{fontSize:14,fontWeight:'700',color:'#193c38'},
 warning:{color:'#b45309',fontSize:12},
 card:{borderWidth:1,borderColor:'#e2e8f0',borderRadius:16,padding:14,gap:12},
 button:{alignItems:'center',borderRadius:9,paddingVertical:10,paddingHorizontal:6,margin:2},
 active:{backgroundColor:'#134e4a'}
});

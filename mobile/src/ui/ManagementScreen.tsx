import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Line, Polyline} from 'react-native-svg';
import {bankTotal, bankTrend, type FinanceView, type FinanceSnapshot} from '../../../lib/finance/model';
import {bankSegments, plRows, previousMonth, statementPeriod} from '../../../lib/finance/presentation';
import {colors} from './theme';

const yen=(v:number)=>`¥${v.toLocaleString('ja-JP')}`;
const timestamp=(v:string|null)=>v?new Date(v).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'未確認';
export function ManagementScreen({loadFinance,offline,children}:{loadFinance?:()=>Promise<FinanceView>;offline:boolean;children:React.ReactNode}) {
 const [section,setSection]=useState<'finance'|'sales'|null>(null);
 // Revoked/offline access unmounts the finance view and discards its in-memory data.
 useEffect(()=>{if(!loadFinance||offline)setSection(current=>current==='finance'?null:current);},[loadFinance,offline]);
 return <View style={{flex:1,backgroundColor:colors.paper}}>
  {section===null?<View style={s.choices} accessibilityLabel="経営分析の切り替え">
   {loadFinance&&<Pressable accessibilityRole="tab" accessibilityState={{selected:section==='finance'}} onPress={()=>setSection('finance')} style={[s.choice,section==='finance'&&s.active]}><Text style={s.choiceText}>マネーフォワード</Text></Pressable>}
   <Pressable accessibilityRole="tab" accessibilityState={{selected:section==='sales'}} onPress={()=>setSection('sales')} style={[s.choice,section==='sales'&&s.active]}><Text style={s.choiceText}>売上</Text></Pressable>
  </View>:<Pressable accessibilityRole="button" accessibilityLabel="経営分析に戻る" onPress={()=>setSection(null)} style={s.back}><Text style={s.choiceText}>‹ 経営分析に戻る</Text></Pressable>}
  {section==='finance'&&loadFinance&&!offline?<FinanceScreen load={loadFinance}/>:section==='sales'?children:<View style={s.empty}><Text style={s.heading}>経営分析</Text><Text style={s.note}>上のメニューから表示する分析を選択してください。</Text></View>}
 </View>;
}
function FinanceScreen({load}:{load:()=>Promise<FinanceView>}) {
 const [view,setView]=useState<FinanceView|null>(null),[error,setError]=useState(false),[revision,reload]=useState(0),[month,setMonth]=useState('');
 useEffect(()=>{let active=true;setView(null);setError(false);void load().then(value=>{if(active){setView(value);const ledger=value.record?.snapshot.ledger;setMonth([...(ledger?.months??[]).map(m=>m.month),...(ledger?.balanceSheets??[]).map(m=>m.month)].sort().at(-1)??'');}}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[load,revision]);
 if(error)return <View style={s.empty}><Text accessibilityRole="alert">財務情報を取得できませんでした。</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>;
 if(!view)return <View style={s.empty}><ActivityIndicator/><Text>財務情報を読み込み中…</Text></View>;
 if(!view.record)return <View style={s.empty}><Text style={s.heading}>財務情報は未登録です</Text><Text style={s.note}>マネーフォワードの画面で確認したデータの取り込み後に表示されます。</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>;
 const {snapshot,importedAt}=view.record, ledger=snapshot.ledger, selected=ledger?.months.find(m=>m.month===month),bs=ledger?.balanceSheets.find(m=>m.month===month);
 const months=Array.from(new Set([...(ledger?.months??[]).map(m=>m.month),...(ledger?.balanceSheets??[]).map(m=>m.month)])).sort();
 const priorMonth=month?previousMonth(month):'',prior=ledger?.months.find(m=>m.month===priorMonth),priorBs=ledger?.balanceSheets.find(m=>m.month===priorMonth);
 const period=month&&ledger?statementPeriod(month,ledger.asOf):null,priorPeriod=priorMonth&&ledger?statementPeriod(priorMonth,ledger.asOf):null;
 return <ScrollView contentContainerStyle={s.body}>
  <View style={s.row}><Text style={s.heading}>マネーフォワード</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>
  <Text style={s.note}>画面確認データ・手動取り込み</Text>
  <View style={s.card}><Text style={s.note}>銀行残高合計 / {snapshot.asOf} 時点</Text><Text style={s.total}>{yen(bankTotal(snapshot))}</Text>{snapshot.bankAccounts.map(a=><View key={a.id} style={s.row}><Text style={s.account}>{a.label}</Text><Text style={s.value}>{yen(a.balance)}</Text></View>)}</View>
  <View style={s.card}><Text style={s.heading}>銀行残高の推移 / 12か月</Text><BankChart snapshot={snapshot}/><Text style={s.note}>当月は {snapshot.asOf} 時点。未取得の月は空欄です。</Text>{snapshot.bankMonthEnds.filter(p=>bankTrend(snapshot).some(t=>!t.current&&t.date===p.date)).map(p=><Text key={p.date} style={s.note}>{p.date}：{p.source}</Text>)}</View>
  <View style={s.card}><Text style={s.heading}>月次決算</Text><ScrollView horizontal contentContainerStyle={{gap:8}}>{months.map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:m===month}} onPress={()=>setMonth(m)} style={[s.button,m===month&&s.active]}><Text>{m}</Text></Pressable>)}</ScrollView>
   {period&&priorPeriod&&<>
    <Text style={s.heading}>PL / 損益</Text>
    <Comparison rows={plRows(selected).map((row,i)=>({...row,previous:plRows(prior)[i].value}))} currentLabel={period.label} previousLabel={priorPeriod.label}/>
    {period.partial&&<Text style={s.note}>選択月は途中の累計です。前月の月全体と集計期間が異なります。</Text>}
    <Text style={s.heading}>BS / 財政状態</Text>
    <Comparison rows={[{label:'資産',value:bs?.assets,previous:priorBs?.assets},{label:'負債',value:bs?.liabilities,previous:priorBs?.liabilities},{label:'純資産',value:bs?.equity,previous:priorBs?.equity}]} currentLabel={period.balanceLabel} previousLabel={priorPeriod.balanceLabel}/>
    <Text style={s.note}>未取得の値は「未取得」と表示します。</Text>
   </>}
   {!ledger&&<Text style={s.note}>決算データは未登録です。</Text>}
  </View>
  <View style={s.card}><Text style={s.heading}>データの出典・更新日時</Text><Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(snapshot.source.url)}><Text style={{color:colors.blue}}>{snapshot.source.label} ↗</Text></Pressable><Text style={s.note}>銀行データ基準日：{snapshot.asOf}{'\n'}画面確認：{timestamp(snapshot.source.observedAt)}{'\n'}MF画面上の最終同期：{timestamp(snapshot.source.syncedAt)}{'\n'}BELLO取り込み：{timestamp(importedAt)}</Text>{ledger&&<Text style={s.note}>決算データ基準日：{ledger.asOf}{'\n'}決算出典：{ledger.source}</Text>}</View>
 </ScrollView>;
}
function BankChart({snapshot}:{snapshot:FinanceSnapshot}) {
 let scroll:React.ElementRef<typeof ScrollView>|null=null;
 const points=bankTrend(snapshot),known=points.flatMap(p=>p.balance===null?[]:[p.balance]);
 const lo=Math.min(0,...known),hi=Math.max(1,...known),y=(v:number)=>115-(v-lo)/(hi-lo)*100;
 const column=104,width=points.length*column,x=(i:number)=>i*column+column/2;
 return <ScrollView horizontal ref={value=>{scroll=value;}} onContentSizeChange={()=>scroll?.scrollToEnd({animated:false})} accessibilityLabel="銀行残高の推移。横にスクロールして各月を確認できます。"><View style={{width}}>
  <Svg width={width} height={135} accessibilityLabel="取得済みの銀行残高を折れ線で表示。未取得の月では線を分断しています。">
   <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={colors.border}/>
   {bankSegments(points).filter(segment=>segment.length>1).map(segment=><Polyline key={segment[0].date} points={segment.map(p=>x(p.index)+','+y(p.balance)).join(' ')} fill="none" stroke={colors.turquoise} strokeWidth={3}/>)}
   {points.map((p,i)=>p.balance===null?null:<Circle key={p.date} cx={x(i)} cy={y(p.balance)} r={5} fill={p.current?colors.orange:colors.turquoise}/>)}
  </Svg>
  <View style={{flexDirection:'row'}}>{points.map(p=><View key={p.date} style={{width:column,alignItems:'center',gap:3}}><Text style={s.chartDate}>{p.date}</Text><Text style={s.chartValue}>{p.balance===null?'未取得':yen(p.balance)}</Text><Text style={s.chartDate}>{p.current?'基準日時点':'月末'}</Text></View>)}</View>
 </View></ScrollView>;
}
function Comparison({rows,currentLabel,previousLabel}:{rows:{label:string,value:number|undefined,previous:number|undefined}[];currentLabel:string;previousLabel:string}) {
 return <View style={{gap:10}}>
  <View style={s.comparisonRow}><View style={s.comparisonCell}><Text style={s.note}>選択月</Text><Text style={s.period}>{currentLabel}</Text></View><View style={s.comparisonCell}><Text style={s.note}>前月</Text><Text style={s.period}>{previousLabel}</Text></View></View>
  {rows.map(row=><View key={row.label} style={s.metric}><Text style={s.account}>{row.label}</Text><View style={s.comparisonRow}><Text accessibilityLabel={row.label+' 選択月 '+(row.value===undefined?'未取得':yen(row.value))} style={s.comparisonValue}>{row.value===undefined?'未取得':yen(row.value)}</Text><Text accessibilityLabel={row.label+' 前月 '+(row.previous===undefined?'未取得':yen(row.previous))} style={s.comparisonValue}>{row.previous===undefined?'未取得':yen(row.previous)}</Text></View></View>)}
 </View>;
}
const s=StyleSheet.create({back:{minHeight:44,paddingHorizontal:16,justifyContent:'center',borderBottomWidth:1,borderColor:colors.border},choices:{flexDirection:'row',gap:8,padding:12,borderBottomWidth:1,borderColor:colors.border},choice:{flex:1,minHeight:48,padding:8,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:colors.surface},choiceText:{fontWeight:'700',fontSize:14,color:colors.text},active:{backgroundColor:'#DDF1F3'},empty:{flex:1,padding:24,gap:16,justifyContent:'center',alignItems:'center'},body:{padding:16,gap:16},card:{padding:16,gap:12,borderRadius:12,backgroundColor:colors.surface},heading:{fontWeight:'700',fontSize:17,color:colors.text},note:{fontSize:12,color:colors.muted,lineHeight:20},total:{fontSize:30,fontWeight:'700',color:colors.text},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},account:{flex:1,color:colors.text,fontSize:13},value:{fontVariant:['tabular-nums'],fontSize:13,color:colors.text},button:{minHeight:44,padding:12,borderRadius:8,backgroundColor:colors.surface,justifyContent:'center',alignItems:'center'},chartDate:{fontSize:11,color:colors.muted},chartValue:{fontSize:12,color:colors.text,fontVariant:['tabular-nums']},comparisonRow:{flexDirection:'row',gap:12},comparisonCell:{flex:1},period:{fontSize:12,color:colors.text,lineHeight:18},metric:{gap:4,paddingBottom:8,borderBottomWidth:1,borderColor:colors.border},comparisonValue:{flex:1,fontSize:13,color:colors.text,fontVariant:['tabular-nums']}});


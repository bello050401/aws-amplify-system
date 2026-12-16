import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Line, Rect} from 'react-native-svg';
import {bankTotal, bankTrend, waterfall, type FinanceView, type FinanceSnapshot} from '../../../lib/finance/model';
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
 return <ScrollView contentContainerStyle={s.body}>
  <View style={s.row}><Text style={s.heading}>マネーフォワード</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>
  <Text style={s.note}>画面確認データ・手動取り込み</Text>
  <View style={s.card}><Text style={s.note}>銀行残高合計 / {snapshot.asOf} 時点</Text><Text style={s.total}>{yen(bankTotal(snapshot))}</Text>{snapshot.bankAccounts.map(a=><View key={a.id} style={s.row}><Text style={s.account}>{a.label}</Text><Text style={s.value}>{yen(a.balance)}</Text></View>)}</View>
  <View style={s.card}><Text style={s.heading}>銀行残高の推移 / 12か月</Text><BankChart snapshot={snapshot}/><Text style={s.note}>当月は {snapshot.asOf} 時点。未取得の月は空欄です。</Text>{snapshot.bankMonthEnds.filter(p=>bankTrend(snapshot).some(t=>!t.current&&t.date===p.date)).map(p=><Text key={p.date} style={s.note}>{p.date}：{p.source}</Text>)}</View>
  <View style={s.card}><Text style={s.heading}>月次決算</Text><ScrollView horizontal contentContainerStyle={{gap:8}}>{months.map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:m===month}} onPress={()=>setMonth(m)} style={[s.button,m===month&&s.active]}><Text>{m}</Text></Pressable>)}</ScrollView>
   {selected?<><Text style={s.heading}>PL / {month}</Text><WaterfallChart month={selected}/><Text style={s.note}>差額は純利益と営業利益の差です。税額の内訳は推定していません。</Text></>:<Text style={s.note}>選択月のPLは未取得です。</Text>}
   {bs?<><Text style={s.heading}>BS / {month}</Text><BalanceChart bs={bs}/></>:<Text style={s.note}>選択月のBSは未取得です。</Text>}
   {!ledger&&<Text style={s.note}>決算データは未登録です。</Text>}
  </View>
  <View style={s.card}><Text style={s.heading}>データの出典・更新日時</Text><Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(snapshot.source.url)}><Text style={{color:colors.blue}}>{snapshot.source.label} ↗</Text></Pressable><Text style={s.note}>銀行データ基準日：{snapshot.asOf}{'\n'}画面確認：{timestamp(snapshot.source.observedAt)}{'\n'}MF画面上の最終同期：{timestamp(snapshot.source.syncedAt)}{'\n'}BELLO取り込み：{timestamp(importedAt)}</Text>{ledger&&<Text style={s.note}>決算データ基準日：{ledger.asOf}{'\n'}決算出典：{ledger.source}</Text>}</View>
 </ScrollView>;
}
function BankChart({snapshot}:{snapshot:FinanceSnapshot}) {
 let scroll:React.ElementRef<typeof ScrollView>|null=null;
 const points=bankTrend(snapshot),lo=Math.min(0,...points.map(p=>p.balance??0)),hi=Math.max(1,...points.map(p=>p.balance??0)),y=(v:number)=>110-(v-lo)/(hi-lo)*100;
 return <ScrollView horizontal ref={value=>{scroll=value;}} onContentSizeChange={()=>scroll?.scrollToEnd({animated:false})}><View style={{width:600}}><Svg width={600} height={125}><Line x1={0} x2={600} y1={y(0)} y2={y(0)} stroke={colors.border}/>{points.map((p,i)=>p.balance===null?null:<Rect key={p.date} x={i*50+15} y={y(Math.max(0,p.balance))} width={22} height={Math.max(1,Math.abs(y(p.balance)-y(0)))} fill={p.current?colors.orange:colors.turquoise}/>)}</Svg><View style={s.row}>{points.map(p=><View key={p.date} style={{width:50,alignItems:'center'}}><Text style={s.small}>{p.date.slice(2,7)}</Text><Text style={s.small}>{p.balance===null?'未取得':yen(p.balance)}</Text>{p.current&&<Text style={s.small}>当月途中</Text>}</View>)}</View></View></ScrollView>;
}
function WaterfallChart({month}:{month:NonNullable<FinanceSnapshot['ledger']>['months'][number]}) {
 const steps=waterfall(month),lo=Math.min(0,...steps.flatMap(p=>[p.start,p.end])),hi=Math.max(1,...steps.flatMap(p=>[p.start,p.end])),y=(v:number)=>110-(v-lo)/(hi-lo)*100;
 return <View><Svg width="100%" height={125} viewBox="0 0 320 125"><Line x1={0} x2={320} y1={y(0)} y2={y(0)} stroke={colors.border}/>{steps.map((p,i)=><React.Fragment key={p.label}><Rect x={i*64+10} y={y(Math.max(p.start,p.end))} width={43} height={Math.max(1,Math.abs(y(p.start)-y(p.end)))} fill={p.delta>=0?colors.turquoise:colors.orange}/><Line x1={i*64+53} x2={(i+1)*64+10} y1={y(p.end)} y2={y(p.end)} stroke={colors.border}/></React.Fragment>)}<Rect x={266} width={43} y={y(Math.max(0,month.netIncome))} height={Math.max(1,Math.abs(y(0)-y(month.netIncome)))} fill={month.netIncome>=0?colors.blue:colors.danger}/></Svg>{steps.map(p=><View key={p.label} style={s.row}><Text style={s.account}>{p.label}</Text><Text style={s.value}>{yen(p.delta)}</Text></View>)}<View style={s.row}><Text style={s.heading}>当期純利益</Text><Text style={s.value}>{yen(month.netIncome)}</Text></View></View>;
}
function BalanceChart({bs}:{bs:NonNullable<FinanceSnapshot['ledger']>['balanceSheets'][number]}) {
 const max=Math.max(1,Math.abs(bs.assets),Math.abs(bs.liabilities)+Math.abs(bs.equity));
 return <View>{([{label:'資産',amount:bs.assets,color:colors.turquoise},{label:'負債',amount:bs.liabilities,color:colors.orange},{label:'純資産',amount:bs.equity,color:colors.blue}]).map(p=><View key={p.label}><View style={s.row}><Text>{p.label}</Text><Text style={s.value}>{yen(p.amount)}</Text></View><View style={{height:12,width:`${Math.abs(p.amount)/max*100}%`,backgroundColor:p.color,marginVertical:5}}/></View>)}<Text style={s.note}>資産 {yen(bs.assets)} = 負債・純資産 {yen(bs.liabilities+bs.equity)}</Text></View>;
}
const s=StyleSheet.create({back:{minHeight:44,paddingHorizontal:16,justifyContent:'center',borderBottomWidth:1,borderColor:colors.border},choices:{flexDirection:'row',gap:8,padding:12,borderBottomWidth:1,borderColor:colors.border},choice:{flex:1,minHeight:48,padding:8,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:colors.surface},choiceText:{fontWeight:'700',fontSize:14,color:colors.text},active:{backgroundColor:'#DDF1F3'},empty:{flex:1,padding:24,gap:16,justifyContent:'center',alignItems:'center'},body:{padding:16,gap:16},card:{padding:16,gap:12,borderRadius:12,backgroundColor:colors.surface},heading:{fontWeight:'700',fontSize:17,color:colors.text},note:{fontSize:12,color:colors.muted,lineHeight:20},total:{fontSize:30,fontWeight:'700',color:colors.text},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},account:{flex:1,color:colors.text,fontSize:13},value:{fontVariant:['tabular-nums'],fontSize:13,color:colors.text},button:{minHeight:44,padding:12,borderRadius:8,backgroundColor:colors.surface,justifyContent:'center',alignItems:'center'},small:{fontSize:9,color:colors.muted}});


import {capitalSeries,capitalModes,capitalNote,type CapitalMode} from '../../../lib/finance/capital';
import {debtSeries,debtModes,debtNote,type DebtMode} from '../../../lib/finance/debt';
import type {Flash} from '../../../lib/finance/flash';
import type {LedgerMonth} from '../../../lib/finance/model';
import {flashView} from '../../../lib/finance/flash';
import {series,percent,explanation} from '../../../lib/finance/ratios';
import {blocks,endOf,startOf,type Closing} from '../../../lib/finance/closing';
import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Line, Polyline} from 'react-native-svg';
import {bankTotal, bankTrend, type FinanceView, type FinanceSnapshot} from '../../../lib/finance/model';
import {annualOptions, annualStatementView, confirmedPlRows, equityTrend, equityBasisLabel, fiscalYears, bankSegments, plRows, previousMonth, statementMonths, statementMonth, cumulativeProfitAndLoss, referenceKpiRows} from '../../../lib/finance/presentation';
import {colors} from './theme';

const yen=(v:number)=>`¥${v.toLocaleString('ja-JP',{maximumFractionDigits:0})}`;
const timestamp=(v:string|null)=>v?new Date(v).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'未確認';
const entityLabel={individual:'個人事業',incorporation:'設立月（帰属未確定）',corporate:'法人管理表'};
export function ManagementScreen({loadFinance,offline,children,resetKey=0,onSelectAnalysis}:{loadFinance?:()=>Promise<FinanceView>;offline:boolean;children:React.ReactNode;resetKey?:number;onSelectAnalysis?:(section:'sales'|'inventory')=>void}) {
 const [section,setSection]=useState<'finance'|'sales'|'inventory'|null>(null);
 const [visited,setVisited]=useState({finance:false,analysis:false});
 useEffect(()=>{setSection(null);},[resetKey]);
 // Access loss discards private finance state even when its report is hidden.
 useEffect(()=>{if(!loadFinance||offline){setSection(current=>current==='finance'?null:current);setVisited(current=>({...current,finance:false}));}},[loadFinance,offline]);
 const select=(next:'finance'|'sales'|'inventory')=>{
  if(next==='finance'&&(!loadFinance||offline))return;
  if(next!=='finance')onSelectAnalysis?.(next);
  setVisited(current=>({...current,[next==='finance'?'finance':'analysis']:true}));setSection(next);
 };
 return <View style={{flex:1,backgroundColor:colors.paper}}>
  {section===null?<ScrollView contentContainerStyle={s.landing} accessibilityLabel="経営分析の切り替え">
   <Text style={s.heading}>分析を選ぶ</Text><Text style={s.note}>売上・在庫・会計から選択してください。</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="売上を開く" onPress={()=>select('sales')} style={s.choice}><Text style={s.choiceText}>売上</Text><Text style={s.note}>売上・粗利益・販売の推移</Text></Pressable>
   <Pressable accessibilityRole="button" accessibilityLabel="在庫を開く" onPress={()=>select('inventory')} style={s.choice}><Text style={s.choiceText}>在庫</Text><Text style={s.note}>在庫金額・在庫の推移</Text></Pressable>
   {loadFinance&&<Pressable accessibilityRole="button" accessibilityLabel="会計を開く" accessibilityState={{disabled:offline}} disabled={offline} onPress={()=>select('finance')} style={[s.choice,offline&&{opacity:0.5}]}><Text style={s.choiceText}>会計</Text><Text style={s.note}>マネーフォワード・月次・年度決算{offline?'（通信時に利用できます）':''}</Text></Pressable>}
  </ScrollView>:null}
  {visited.finance&&loadFinance&&!offline?<View style={[s.report,section!=='finance'&&s.hidden]} accessibilityElementsHidden={section!=='finance'} importantForAccessibility={section==='finance'?'auto':'no-hide-descendants'}><FinanceScreen load={loadFinance}/></View>:null}
  {visited.analysis?<View style={[s.report,(section===null||section==='finance')&&s.hidden]} accessibilityElementsHidden={section===null||section==='finance'} importantForAccessibility={section===null||section==='finance'?'no-hide-descendants':'auto'}>{children}</View>:null}
 </View>;
}
function FinanceScreen({load}:{load:()=>Promise<FinanceView>}) {
 const [view,setView]=useState<FinanceView|null>(null),[error,setError]=useState(false),[revision,reload]=useState(0),[month,setMonth]=useState(''),[yearSelection,setYearSelection]=useState(''),[showReference,setShowReference]=useState<boolean|null>(null);
 useEffect(()=>{let active=true;setView(null);setError(false);void load().then(value=>{if(active){setView(value);setMonth(value.record?statementMonths(value.record.snapshot).at(-1)??'':'');}}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[load,revision]);
 if(error)return <View style={s.empty}><Text accessibilityRole="alert">財務情報を取得できませんでした。</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>;
 if(!view)return <View style={s.empty}><ActivityIndicator/><Text>財務情報を読み込み中…</Text></View>;
 if(!view.record)return <View style={s.empty}><Text style={s.heading}>財務情報は未登録です</Text><Text style={s.note}>マネーフォワードの画面で確認したデータの取り込み後に表示されます。</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>;
 const {snapshot,importedAt}=view.record, ledger=snapshot.ledger, statement=month?statementMonth(snapshot,month):null,selected=statement?.official;
 const months=statementMonths(snapshot),years=fiscalYears(snapshot),options=annualOptions(snapshot),year=yearSelection||years.at(-1)||'',annual=year?annualStatementView(snapshot,year):null;
 const priorMonth=month?previousMonth(month):'',prior=ledger?.months.find(m=>m.month===priorMonth);
 const period=statement?.period,priorPeriod=statement?.previousPeriod,cumulative=month?cumulativeProfitAndLoss(snapshot,month):null,reference=statement?.reference;
 const referenceExpanded=showReference??!selected;
 const referenceCard=reference&&snapshot.managementKpis&&<View style={s.reference}><Pressable accessibilityRole="button" accessibilityState={{expanded:referenceExpanded}} onPress={()=>setShowReference(!referenceExpanded)} style={s.referenceToggle}><Text style={s.heading}>参考・管理表 · {month}</Text><Text style={s.note}>{entityLabel[reference.entity]} · {referenceExpanded?'閉じる':'開く'}</Text></Pressable>{referenceExpanded&&<><Text style={s.note}>管理表の計算値を円単位に丸めて表示します。元の値は保持します。会計上の粗利・純利益とは異なります。個人事業と法人の数値を混在させず、期中累計には含めません。</Text><Values rows={referenceKpiRows(reference)}/>{reference.note&&<Text style={s.note}>{reference.note}</Text>}<Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(snapshot.managementKpis!.source.url)}><Text style={{color:colors.blue}}>出典：{snapshot.managementKpis.source.label} ↗</Text></Pressable><Text style={s.note}>シート：{snapshot.managementKpis.source.sheet}{'\n'}確認日時：{timestamp(snapshot.managementKpis.source.observedAt)}</Text></>}</View>;
 return <ScrollView contentContainerStyle={s.body}>
  <View style={s.row}><Text style={s.heading}>マネーフォワード</Text><Pressable accessibilityRole="button" onPress={()=>reload(n=>n+1)} style={s.button}><Text>再読み込み</Text></Pressable></View>
  <Text style={s.note}>画面確認データ・手動取り込み</Text>
  <View style={s.card}><Text style={s.note}>銀行残高合計 / {snapshot.asOf} 時点</Text>{view.supplement?.warning&&<Text style={s.note}>{view.supplement.warning}</Text>}<Text style={s.total}>{yen(bankTotal(snapshot))}</Text>{snapshot.bankAccounts.map(a=><View key={a.id} style={s.row}><Text style={s.account}>{a.label}</Text><Text style={s.value}>{yen(a.balance)}</Text></View>)}</View>
  <View style={s.card}><Text style={s.heading}>銀行残高の推移 / 12か月</Text><BankChart snapshot={snapshot}/><Text style={s.note}>当月は {snapshot.asOf} 時点。未取得の月は空欄です。</Text>{snapshot.bankMonthEnds.filter(p=>bankTrend(snapshot).some(t=>!t.current&&t.date===p.date)).map(p=><Text key={p.date} style={s.note}>{p.date}：{p.source}</Text>)}</View>
  {view.flashUnavailable&&<Text style={s.note}>月次速報を取得できませんでした。</Text>}
  {view.flashes?.slice().sort((a,b)=>b.month.localeCompare(a.month)).filter((f,i)=>i===0||f.month===month).map(f=>{
   const v=flashView(f);
   return <View style={s.card} key={f.month}>
    <Text style={s.heading}>{f.month}　{f.final?'確定':'速報・未確定含む'}</Text>
    <Text style={s.total}>営業利益 {yen(v.profit)}</Text>
    <Text style={s.note}>売上 {yen(v.actual.revenue)} ／ 原価 {yen(v.actual.cost)} ／ 販管費 {yen(v.actual.expenses)}</Text>
    <Text style={s.note}>{f.final?'速報との差 '+yen(v.profit-v.projected):'営業利益の幅 '+yen(v.min)+' 〜 '+yen(v.max)+'　荷造運賃 '+yen(v.freight[1])+' 〜 '+yen(v.freight[2])}</Text>
   </View>;
  })}
  <View style={s.card}><Text style={s.heading}>月次決算（MF帳簿・入力途中を含む）</Text><ScrollView horizontal contentContainerStyle={{gap:8}}>{months.map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:m===month}} onPress={()=>{setMonth(m);setShowReference(null);}} style={[s.button,m===month&&s.active]}><Text>{m}</Text></Pressable>)}</ScrollView>
   {!selected&&referenceCard}
   {period&&priorPeriod&&<>
    <Text style={s.heading}>損益計算書（PL）・単月</Text><Text style={s.note}>会計帳簿に基づく各月の収益と費用です。「月次純利益」は選択月の純利益です。</Text>
    <Comparison rows={plRows(selected).map((row,i)=>({...row,previous:plRows(prior)[i].value}))} currentLabel={period.label} previousLabel={priorPeriod.label}/>
    {period.partial&&<Text style={s.note}>選択月は途中の累計です。前月の月全体と集計期間が異なります。</Text>}
    {cumulative&&<View style={s.statementBlock}><Text style={s.heading}>損益計算書（PL）・期中累計</Text><Text style={s.note}>{cumulative.period.label}{'\n'}10月開始</Text><Values rows={plRows(cumulative.total,'fiscal')}/>{!cumulative.complete&&<Text style={s.note}>必要な月の会計帳簿が未取得のため、累計は未取得です。未取得月：{cumulative.missingMonths.join('、')}</Text>}<Text style={s.note}>会計帳簿のみを集計します。参考・管理表の数値は含めません。</Text></View>}
    <MobileBS ledger={snapshot.ledger?.months??[]} reports={view.flashes??[]} key={month} month={month} closings={view.supplement?.closings??[]}/>
    {selected&&referenceCard}
   </>}
   {!ledger&&<Text style={s.note}>決算データは未登録です。</Text>}
  </View>
  <View style={s.card}><Text style={s.heading}>年度決算</Text><Text style={s.note}>対象年度（10月〜翌年9月）</Text><ScrollView horizontal accessibilityLabel="対象年度" contentContainerStyle={{gap:8}}>{options.map(option=><Pressable key={option.id} accessibilityRole="button" accessibilityLabel={option.id.startsWith('statement:')?'確定決算 '+option.id.slice(10):option.id+'年度'} accessibilityState={{selected:option.id===year}} onPress={()=>setYearSelection(option.id)} style={[s.button,option.id===year&&s.active]}><Text>{option.label}</Text></Pressable>)}</ScrollView>
   {annual&&<><Text style={s.note}>{annual.label}{'\n'}{annual.status}</Text><Text style={s.heading}>損益計算書（PL）・年度</Text><Text style={s.note}>{annual.periodLabel}</Text><Values rows={annual.confirmed?confirmedPlRows(annual.confirmed):plRows(annual.total,'fiscal')}/>{annual.confirmed&&<Text style={s.note}>確定決算書の期間合計です。月次帳簿の合計は加算しません。</Text>}{annual.missingMonths.length>0&&<Text style={s.note}>必要な月の会計帳簿が未取得のため、年度の集計額は未取得です。未取得月：{annual.missingMonths.join('、')}</Text>}{!annual.finished&&<Text style={s.note}>年度は未完了です。表示額は基準日までの期中累計で、年間の確定額・年換算額ではありません。</Text>}<Text style={s.heading}>貸借対照表（BS）・年度内の最新残高</Text><Text style={s.note}>{annual.balancePeriod?.balanceLabel??'年度内のBSは未取得'}。月ごとの残高は合算しません。期末日の資料がない場合、期末残高として扱いません。</Text><Values rows={[{label:'資産',value:annual.balanceSheet?.assets},{label:'負債',value:annual.balanceSheet?.liabilities},{label:'純資産',value:annual.balanceSheet?.equity},...(annual.confirmed?[{label:'資本金',value:annual.confirmed.balanceSheet.capital}]:[])]}/><Text style={s.note}>会計帳簿のみを集計します。参考・管理表の数値は含めません。会計基準日：{annual.confirmed?.end??ledger?.asOf??'未取得'}{'\n'}出典：{annual.confirmed?.source.label??ledger?.source??'未取得'}{annual.confirmed&&<>{'\n'}資料ID：{annual.confirmed.source.documentId}{'\n'}確認日時：{timestamp(annual.confirmed.source.observedAt)}</>}</Text>{annual.referenceMonths.length>0&&<Text style={s.note}>年度内の参考・管理表（集計対象外）：{annual.referenceMonths.map(m=>m.month+' '+entityLabel[m.entity]).join('、')}。各月の参考値は月次決算から確認できます。</Text>}</>}
  </View>
  <View style={s.card}><Text style={s.heading}>設立からの純資産推移</Text><EquityChart points={equityTrend(snapshot,view?.flashes,view?.supplement?.closings)}/></View>
  <View style={s.card}><Text style={s.heading}>データの出典・更新日時</Text><Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(snapshot.source.url)}><Text style={{color:colors.blue}}>{snapshot.source.label} ↗</Text></Pressable><Text style={s.note}>銀行データ基準日：{snapshot.asOf}{'\n'}画面確認：{timestamp(snapshot.source.observedAt)}{'\n'}MF画面上の最終同期：{timestamp(snapshot.source.syncedAt)}{'\n'}BELLO取り込み：{timestamp(importedAt)}</Text>{ledger&&<Text style={s.note}>決算データ基準日：{ledger.asOf}{'\n'}決算出典：{ledger.source}</Text>}</View>
 </ScrollView>;
}

function EquityChart({points}:{points:ReturnType<typeof equityTrend>}){
 const [expanded,setExpanded]=useState(false),known=points.flatMap(point=>point.equity===null?[]:[point.equity]);
 if(!points.length)return <Text style={s.note}>設立日・確定決算資料は未登録です。</Text>;
 const lo=Math.min(0,...known),hi=Math.max(1,...known),column=124,width=points.length*column,x=(i:number)=>i*column+column/2,y=(v:number)=>115-(v-lo)/(hi-lo)*100;
 const segments=bankSegments(points.map(point=>({date:point.date,balance:point.basis==='inferred'?null:point.equity,current:false})));
 return <><Text style={s.note}>橙色は速報予測、青緑色は帳簿の値です。経理の締め確認後、速報を月末BSの実績に切り替えます。</Text><ScrollView horizontal accessibilityLabel="設立からの純資産推移"><View style={{width}}><Svg width={width} height={135} accessibilityLabel="純資産の推移。速報予測は橙色、設立時の推定は白抜き。"><Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={colors.border}/>{segments.filter(segment=>segment.length>1).map(segment=><Polyline key={segment[0].date} points={segment.map(point=>x(point.index)+','+y(point.balance)).join(' ')} fill="none" stroke={colors.turquoise} strokeWidth={3}/>)}{points.map((point,index)=>point.equity===null?null:<Circle key={point.date+point.basis} cx={x(index)} cy={y(point.equity)} r={point.basis==='inferred'?6:5} fill={point.basis==='forecast'?'#d97706':point.basis==='inferred'?'#FFF7ED':colors.turquoise} stroke={point.basis==='forecast'?'#92400e':point.basis==='inferred'?'#C2410C':colors.turquoise} strokeWidth={2}/>)}</Svg><View style={{flexDirection:'row'}}>{points.map(point=><View key={point.date+point.basis} style={{width:column,alignItems:'center',paddingHorizontal:4,gap:3}}><Text style={s.chartDate}>{point.date}</Text><Text style={s.chartValue}>{point.equity===null?'未取得':yen(point.equity)}</Text><Text style={s.chartDate}>{equityBasisLabel[point.basis]}</Text></View>)}</View></View></ScrollView><Pressable accessibilityRole="button" accessibilityLabel="純資産の金額・出典" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={s.button}><Text>純資産の金額・出典 {expanded?'閉じる':'開く'}</Text></Pressable>{expanded&&points.map(point=><View key={point.date+point.basis} style={s.metric}><Text style={s.note}>{point.date} · {point.equity===null?'未取得':yen(point.equity)} · {equityBasisLabel[point.basis]}</Text><Text style={s.note}>出典：{point.source}</Text>{point.note&&<Text style={s.note}>{point.note}</Text>}</View>)}</>;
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
function Values({rows}:{rows:{label:string,value:number|undefined}[]}) {
 return <View style={{gap:10}}>{rows.map(row=><View key={row.label} style={s.row}><Text style={s.account}>{row.label}</Text><Text style={s.value}>{row.value===undefined?'未取得':yen(row.value)}</Text></View>)}</View>;
}
const s=StyleSheet.create({statementBlock:{gap:12,paddingVertical:12,borderTopWidth:1,borderBottomWidth:1,borderColor:colors.border},reference:{gap:12,padding:12,borderRadius:8,backgroundColor:'#FFF8E6'},referenceToggle:{minHeight:44,justifyContent:'center',gap:4},back:{minHeight:44,paddingHorizontal:16,justifyContent:'center',borderBottomWidth:1,borderColor:colors.border},report:{flex:1},hidden:{display:'none'},landing:{padding:20,gap:16,flexGrow:1,justifyContent:'center'},choices:{flexDirection:'row',gap:8,padding:12,borderBottomWidth:1,borderColor:colors.border},choice:{minHeight:88,padding:16,gap:8,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:colors.surface},choiceText:{fontWeight:'700',fontSize:14,color:colors.text},active:{backgroundColor:'#DDF1F3'},empty:{flex:1,padding:24,gap:16,justifyContent:'center',alignItems:'center'},body:{padding:16,gap:16},card:{padding:16,gap:12,borderRadius:12,backgroundColor:colors.surface},heading:{fontWeight:'700',fontSize:17,color:colors.text},note:{fontSize:12,color:colors.muted,lineHeight:20},total:{fontSize:30,fontWeight:'700',color:colors.text},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},account:{flex:1,color:colors.text,fontSize:13},value:{fontVariant:['tabular-nums'],fontSize:13,color:colors.text},button:{minHeight:44,padding:12,borderRadius:8,backgroundColor:colors.surface,justifyContent:'center',alignItems:'center'},chartDate:{fontSize:11,color:colors.muted},chartValue:{fontSize:12,color:colors.text,fontVariant:['tabular-nums']},comparisonRow:{flexDirection:'row',gap:12},comparisonCell:{flex:1},period:{fontSize:12,color:colors.text,lineHeight:18},metric:{gap:4,paddingBottom:8,borderBottomWidth:1,borderColor:colors.border},comparisonValue:{flex:1,fontSize:13,color:colors.text,fontVariant:['tabular-nums']}});


function MobileBS({month,closings,ledger,reports}:{month:string,closings:Closing[],ledger:LedgerMonth[],reports:Flash[]}){
 const [capital,setCapital]=useState<CapitalMode>('fiscal');
 const [mode,setMode]=useState<DebtMode>('fiscal');
 const [selected,select]=useState(month);
 const c=closings.find(x=>x.month===selected);
 const parts=c?blocks(c):[];
 return <View style={s.statementBlock}>
  <Text style={s.heading}>貸借対照表（BS）</Text>
  <Text style={s.note}>選択期間　{c?.confirmed?.start??startOf(selected)} 〜</Text>
  <ScrollView horizontal contentContainerStyle={{gap:8}}>{closings.map(x=><Pressable key={x.month} accessibilityRole="button" accessibilityState={{selected:x.month===selected}} style={[s.button,x.month===selected&&s.active]} onPress={()=>select(x.month)}><Text>{x.confirmed?x.confirmed.label+'確定 ':''}{endOf(x.month)}{x.asOf!==endOf(x.month)?'（月途中）':''}</Text></Pressable>)}</ScrollView>
  <Text style={s.note}>{c?(c.confirmed?c.confirmed.label+' 確定決算書 · ':'マネーフォワード 決算書 · ')+c.asOf+' 時点の帳簿残高':'科目明細は未取得です。'}</Text>
  {parts.map(b=><View key={b.label}><Text style={s.heading}>{b.label}</Text>
   {b.rows.map((r,i)=><View key={i} style={s.row}><Text style={[s.account,{paddingLeft:7*r.depth,fontWeight:r.depth?'400':'700'}]}>{r.label}</Text><Text style={s.value}>{yen(r.value)}</Text></View>)}
   <Text style={s.heading}>{b.label}合計　{yen(b.total)}</Text></View>)}
  {c&&<><Text style={s.heading}>負債・純資産の部合計　{yen(parts[1].total+parts[2].total)}</Text>
   <Text style={s.heading}>財務比率の月別推移</Text>
   {series(closings,selected).map(({name,color,formula,delta,point,points})=><View key={name} style={s.statementBlock}>
    <Text style={[s.heading,{color}]}>{name}　{percent(point.value)}　{delta}</Text>
    <Text style={s.note}>{formula}</Text>
    <ScrollView horizontal><View>
     <Svg width={points.length*78} height={72}>
      {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<Line key={j} x1={j*78-39} x2={j*78+39} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth={2} strokeDasharray={p.partial?'4 3':undefined}/>:null)}
      {points.map((p,j)=>p.y===null?null:<Circle key={p.month} cx={j*78+39} cy={p.y} r={4} stroke={color} fill={p.active?color:'white'}/>)}
     </Svg>
     <View style={{flexDirection:'row'}}>{points.map(p=><Pressable key={p.month} accessibilityRole="button" accessibilityState={{selected:p.active}} onPress={()=>select(p.month)} style={{width:78}}><Text style={{color,textAlign:'center',fontWeight:p.active?'700':'400'}}>{percent(p.value)}{'\n'}{p.month}{p.partial?'\n月途中':''}</Text></Pressable>)}</View>
    </View></ScrollView>
   </View>)}
   <Text style={s.note}>縦軸は指標ごとに異なります。{explanation}</Text>
   <Text style={s.heading}>営業運転資金の月別推移</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{capitalModes.map(([k,label])=><Pressable key={k} style={[s.button,capital===k&&s.active]} accessibilityRole="button" accessibilityState={{selected:k===capital}} onPress={()=>setCapital(k)}><Text>{label}</Text></Pressable>)}</View>
   {capitalSeries(closings,selected,ledger,capital).map(({name,color,money,point,points})=><View key={name} style={s.statementBlock}>
    <Text style={[s.heading,{color}]}>{name}　{money&&point.amount!==null?yen(point.amount):point.text}</Text>
    <Text style={s.note}>{point.caption}　{money?'売上債権 '+yen(point.receivables)+' ＋ 棚卸資産 '+yen(point.inventory)+' − 仕入債務 '+yen(point.payable):'月商 '+(point.average===null?'—':yen(Math.round(point.average)))}</Text>
    <ScrollView horizontal><View>
     <Svg width={points.length*92} height={72}>
      {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<Line key={j} x1={j*92-46} x2={j*92+46} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth={2} strokeDasharray={p.provisional?'4 3':undefined}/>:null)}
      {points.map((p,j)=>p.y===null?null:<Circle key={p.month} cx={j*92+46} cy={p.y} r={4} stroke={color} fill={p.active?color:'white'}/>)}
     </Svg>
     <View style={{flexDirection:'row'}}>{points.map(p=><Pressable key={p.month} accessibilityRole="button" accessibilityState={{selected:p.active}} onPress={()=>select(p.month)} style={{width:92}}><Text style={{color,textAlign:'center',fontWeight:p.active?'700':'400'}}>{p.text}{'\n'}{p.month}{p.provisional?'\n速報含む':''}</Text></Pressable>)}</View>
    </View></ScrollView>
   </View>)}
   <Text style={s.note}>{capitalNote}</Text>
   <Text style={s.heading}>借入金の返済能力</Text>
   <View style={{flexDirection:'row',gap:8}}>{debtModes.map(([k,label])=><Pressable key={k} style={[s.button,mode===k&&s.active]} accessibilityRole="button" accessibilityState={{selected:k===mode}} onPress={()=>setMode(k)}><Text>{label}</Text></Pressable>)}</View>
   {debtSeries(closings,selected,ledger,reports,mode).map(({name,color,formula,point,points})=><View key={name} style={s.statementBlock}>
    <Text style={[s.heading,{color}]}>{name}　{point.text}</Text>
    <Text style={s.note}>{formula}　{point.n===null?"未取得":yen(point.n)} ／ {point.caption}{point.provisional?" 速報含む":""}{point.missingDep?"（未取得の償却費は加算せず）":""}</Text>
    <ScrollView horizontal><View>
     <Svg width={points.length*92} height={72}>
      {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<Line key={j} x1={j*92-46} x2={j*92+46} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth={2} strokeDasharray={p.provisional?'4 3':undefined}/>:null)}
      {points.map((p,j)=>p.y===null?null:<Circle key={p.month} cx={j*92+46} cy={p.y} r={4} stroke={color} fill={p.active?color:'white'}/>)}
     </Svg>
     <View style={{flexDirection:'row'}}>{points.map(p=><Pressable key={p.month} accessibilityRole="button" accessibilityState={{selected:p.active}} onPress={()=>select(p.month)} style={{width:92}}><Text style={{color,textAlign:'center',fontWeight:p.active?'700':'400'}}>{p.text}{'\n'}{p.month}{p.provisional?'\n速報含む':''}</Text></Pressable>)}</View>
    </View></ScrollView>
   </View>)}
   <Text style={s.note}>{debtNote}</Text></>}
 </View>;
}

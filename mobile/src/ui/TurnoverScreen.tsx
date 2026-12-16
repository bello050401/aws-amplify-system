import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Modal,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import type {TurnoverReport} from '../../../lib/inventory/turnover/reportTypes';
import {colors} from './theme';

export interface TurnoverScreenProps {header?:React.ReactNode;load:(signal?:AbortSignal)=>Promise<TurnoverReport>;offline:boolean;openDetails?:()=>Promise<void>}
const amount=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?'¥'+Math.round(n).toLocaleString('ja-JP'):'未算出';
const number=(n:number|null|undefined,unit='')=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('ja-JP',{maximumFractionDigits:1})+unit:'未算出';
const normalize=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('ja-JP').trim();
function Button({label,onPress,disabled=false,selected=false}:{label:string;onPress:()=>void;disabled?:boolean;selected?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress} style={[s.button,selected&&s.selected,disabled&&s.disabled]}><Text style={[s.buttonText,selected&&s.selectedText]}>{label}</Text></Pressable>;
}
function Section({title,children}:{title:string;children:React.ReactNode}) {return <View style={s.section}><Text accessibilityRole="header" style={s.heading}>{title}</Text>{children}</View>;}
function Note({children}:{children:React.ReactNode}) {return <Text style={s.note}>{children}</Text>;}
function Values({rows}:{rows:[string,string][]}) {return <View>{rows.map(([label,value])=><View key={label} style={s.valueRow}><Text style={s.label}>{label}</Text><Text selectable style={s.value}>{value}</Text></View>)}</View>;}
function Choice({label,value,choices,onChange}:{label:string;value:string;choices:{key:string;label:string}[];onChange:(key:string)=>void}) {
  const [open,setOpen]=useState(false);
  return <View><Text style={s.label}>{label}</Text><Button label={choices.find(c=>c.key===value)?.label??'選択してください'} onPress={()=>setOpen(true)}/>
    <Modal visible={open} transparent animationType="slide" onRequestClose={()=>setOpen(false)}><View style={s.shade}><View style={s.sheet}><Text accessibilityRole="header" style={s.heading}>{label}</Text><ScrollView>{choices.map(c=><Button key={c.key} label={c.label} selected={c.key===value} onPress={()=>{onChange(c.key);setOpen(false);}}/>)}</ScrollView><Button label="閉じる" onPress={()=>setOpen(false)}/></View></View></Modal>
  </View>;
}
function Pager({page,pages,onChange}:{page:number;pages:number;onChange:(page:number)=>void}) {return <View style={s.pager}><Button label="前へ" disabled={page===0} onPress={()=>onChange(page-1)}/><Text style={s.note}>{pages?`${page+1} / ${pages}ページ`:'0件'}</Text><Button label="次へ" disabled={page+1>=pages} onPress={()=>onChange(page+1)}/></View>;}

export function TurnoverScreen({load,offline,openDetails,header}:TurnoverScreenProps) {
  const [state,setState]=useState<{owner:typeof load;data:TurnoverReport|null;busy:boolean;error:string}>({owner:load,data:null,busy:!offline,error:''});
  const [detailError,setDetailError]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [tab,setTab]=useState('period');
  const generation=useRef(0);
  useEffect(()=>{
    const id=++generation.current,controller=new AbortController();
    setState(previous=>({owner:load,data:previous.owner===load?previous.data:null,busy:!offline,error:''}));
    if(!offline) void load(controller.signal).then(data=>{if(!controller.signal.aborted&&id===generation.current)setState({owner:load,data,busy:false,error:''});},(error:unknown)=>{if(!controller.signal.aborted&&id===generation.current){const denied=typeof error==='object'&&error!==null&&'name' in error&&error.name==='TurnoverAccessError';setState(previous=>({...previous,data:denied?null:previous.data,busy:false,error:denied?'在庫回転分析の閲覧権限を確認できません。管理者アカウントでログインし直してください。':'在庫回転分析を取得できませんでした。再読み込みしてください。'}));}});
    return()=>controller.abort();
  },[load,offline,attempt]);
  // The parent keys this screen by account. Also hide data synchronously if its read port changes.
  const data=state.owner===load?state.data:null;
  return <ScrollView style={s.screen} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
    {header}
    <View style={s.topLine}><Text accessibilityRole="header" style={s.title}>販売実績</Text>{data&&<ReportDate report={data}/>}</View>
    {detailError&&<Text accessibilityRole="alert" style={s.warning}>詳細画面を開けませんでした。</Text>}
    {state.busy&&<View accessibilityLiveRegion="polite" style={s.loading}><ActivityIndicator color={colors.blue}/><Text style={s.note}>販売実績を読み込んでいます。</Text></View>}
    {offline&&<Text accessibilityRole="alert" style={s.warning}>圏外です。{data?'表示中の分析は前回取得した結果です。通信復旧後に再読み込みします。':'通信できる状態で分析を読み込んでください。'}</Text>}
    {state.error&&<Text accessibilityRole="alert" style={s.warning}>{state.error}{data?' 表示中の分析は前回取得した結果です。':''}</Text>}
    {state.error&&<Button label="分析を再読み込み" disabled={offline||state.busy} onPress={()=>setAttempt(v=>v+1)}/>}
    {data&&<>
      <View style={s.tabs}>{[['period','販売期間'],['categories','カテゴリー実績'],['inventory','現在庫'],['validation','根拠・不足']].map(([key,label])=><Pressable key={key} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected:tab===key}} onPress={()=>setTab(key)} style={[s.tab,tab===key&&s.selected]}><Text style={[s.tabText,tab===key&&s.selectedText]}>{label}</Text></Pressable>)}</View>
      {tab==='period'?<History report={data}/>:tab==='categories'?<Categories report={data}/>:tab==='inventory'?<Stock report={data}/>:<Validation report={data}/>}
    </>}
    {!state.error&&<Button label="分析を再読み込み" disabled={offline||state.busy} onPress={()=>setAttempt(v=>v+1)}/>}
    {openDetails&&!offline&&<Button label="小売期限・販売実績の詳細を開く" onPress={()=>{setDetailError(false);void openDetails().catch(()=>setDetailError(true));}}/>}
  </ScrollView>;
}

function ReportDate({report}:{report:TurnoverReport}) {return <Note>{shortDate(report.asOf)}時点</Note>;}
const shortDate=(date:string)=>{const [year,month,day]=date.split('-');return `${year}/${Number(month)}/${Number(day)}`;};

const purchaseExclusionLabels:Record<string,string>={missingDate:'仕入日欠損',invalidDate:'仕入日不正',futureDate:'基準日後の仕入れ',returned:'返品',unknownStatus:'在庫状況不明',unclassified:'カテゴリー未分類',rugs:'ラグ・カーペット'};
const days=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?number(value,'日'):'日数未算出';
function DurationValues({mean,median}:{mean:number|null|undefined;median:number|null|undefined}) {return <View style={s.durationRow}>{[['平均販売日数',mean],['中央値',median]].map(([label,value])=><View key={String(label)} style={s.durationCell}><Text style={s.label}>{label}</Text><Text style={s.durationValue}>{days(value as number|null)}</Text>{typeof value==='number'&&<Note>約{number(value/30.44,'か月')}</Note>}</View>)}</View>;}
function History({report}:{report:TurnoverReport}) {
  const [category,setCategory]=useState(''),[channel,setChannel]=useState('all'),[page,setPage]=useState(0),[filtersOpen,setFiltersOpen]=useState(false);
  const history=report.history,purchases=history.monthlyPurchases??[],sales=history.monthlySaleDurations;
  const categoryNames=Array.from(new Set([...history.groups.map(g=>g.category),...sales.flatMap(m=>Object.keys(m.categories)),...purchases.flatMap(m=>Object.keys(m.categories))])).sort();
  const choices=[{key:'',label:'全カテゴリー'},...categoryNames.map(value=>({key:value,label:value}))];
  const months=Array.from(new Set([...sales.map(m=>m.month),...purchases.map(m=>m.month)])).sort((a,b)=>b.localeCompare(a));
  const rows=months.flatMap(month=>{
    const saleMonth=sales.find(m=>m.month===month),purchaseMonth=purchases.find(m=>m.month===month);
    const saleGroup=category?saleMonth?.categories[category]:saleMonth;
    const sale=channel==='all'?saleGroup:saleGroup?.channels[channel];
    const purchase=category?purchaseMonth?.categories[category]:purchaseMonth;
    return sale||purchase?[{month,sale,purchase}]:[];
  });
  const pages=Math.ceil(rows.length/6),position=Math.min(page,Math.max(0,pages-1));
  return <View style={s.section}>
    <View style={s.topLine}><Text accessibilityRole="header" style={s.heading}>売れるまでの日数</Text><Pressable accessibilityRole="button" accessibilityLabel="絞り込み" accessibilityState={{expanded:filtersOpen}} onPress={()=>setFiltersOpen(v=>!v)} style={s.filterButton}><Text style={s.buttonText}>絞り込み{category||channel!=='all'?'中':''} {filtersOpen?'−':'＋'}</Text></Pressable></View>
    {filtersOpen&&<View style={s.stack}>
    <Choice label="カテゴリー" value={category} choices={choices} onChange={v=>{setCategory(v);setPage(0);}}/>
    <Choice label="成約チャネル" value={channel} choices={[{key:'all',label:'すべてのチャネル'},{key:'retail',label:'通常販売'},{key:'wholesale',label:'業者間販売'},{key:'unknown',label:'チャネル不明'}]} onChange={v=>{setChannel(v);setPage(0);}}/>
    <Note>仕入額は成約チャネルの絞り込みには連動しません。</Note></View>}
    {!rows.length&&<Note>この条件で表示できる月別実績はありません。</Note>}
    {rows.slice(position*6,position*6+6).map(({month,sale,purchase})=><View key={month} style={s.card}>
      <Text style={s.subheading}>{month}{month===report.asOf.slice(0,7)?'（'+Number(report.asOf.slice(5,7))+'/'+Number(report.asOf.slice(8,10))+'まで）':''}</Text>
      {sale?<><DurationValues mean={sale.meanDays} median={sale.medianDays}/><Note>成約{number(sale.units,'点')}のうち{number(sale.datedUnits,'点')}で日数を集計{sale.missingStartUnits?' ／ 開始日欠損'+number(sale.missingStartUnits,'点'):''}{sale.invalidDateUnits?' ／ 日付不整合'+number(sale.invalidDateUnits,'点'):''}</Note></>:<Note>この月の成約記録はありません。</Note>}
      {purchase?<><Values rows={[["実仕入額（仕入月）",purchase.totalCost==null?'合計未算出':amount(purchase.totalCost)],...(purchase.totalCost==null?[["原価判明分",amount(purchase.knownCost)] as [string,string]]:[])]}/><Note>仕入{number(purchase.units,'点')}{purchase.missingCostUnits?' ／ 原価不明'+number(purchase.missingCostUnits,'点'):''}{purchase.missingQuantityRecords?' ／ 数量不明'+number(purchase.missingQuantityRecords,'件'):''}</Note></>:<Note>この月の仕入記録はありません。</Note>}
    </View>)}
    <Pager page={position} pages={pages} onChange={setPage}/>
    <Note>販売開始から販売終了までの日数を、売れた月で集計。中央値は販売日数を短い順に並べた真ん中の値です。</Note>
    <Note>仕入額は仕入れた月の合計（仕入単価×数量）。未販売商品も含みます。</Note>
    {history.monthlySaleDurationExclusions.missingEndUnits>0&&<Note>終了日不明で月別対象外：{number(history.monthlySaleDurationExclusions.missingEndUnits,'点')}。</Note>}
    {Object.entries(history.monthlyPurchaseExclusions??{}).filter(([,value])=>value.recordCount>0).map(([reason,value])=><Note key={reason}>仕入月集計の対象外（{purchaseExclusionLabels[reason]??reason}）：{number(value.recordCount,'件')}</Note>)}
  </View>;
}

function Categories({report}:{report:TurnoverReport}) {
  const durations=report.history.categorySaleDurations??{};
  const categories=Array.from(new Set([...report.history.groups.map(g=>g.category),...Object.keys(durations)]));
  return <Section title="カテゴリー実績">{categories.map(category=>{const g=report.history.groups.find(row=>row.category===category),duration=durations[category]??g?.saleDuration;return <View key={category} style={s.card}><Text style={s.subheading}>{category}</Text><DurationValues mean={duration?.meanDays} median={duration?.medianDays}/>{duration&&<Note>成約{number(duration.units,'点')}のうち{number(duration.datedUnits,'点')}で日数を集計</Note>}{g&&<Values rows={[["在庫",number(g.stockUnits,'点')],["通常販売済",number(g.retailSoldUnits,'点')],["業者間販売済",number(g.wholesaleSoldUnits,'点')],["販売先不明",number(g.unknownSoldUnits,'点')],["平均仕入原価",amount(g.meanCost)],["平均実売価格",amount(g.meanSalePrice)],["平均粗利益",amount(g.meanGrossProfit)],...(g.totalNetProfit==null?[]:[["実質商品利益計",amount(g.totalNetProfit)] as [string,string]])]}/>}</View>;})}</Section>;
}

function Stock({report}:{report:TurnoverReport}) {
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[page,setPage]=useState(0);
  const all=report.simulation.candidates,term=normalize(query);
  const rows=all.filter(row=>(!category||row.category===category)&&(!term||[row.id,row.name,row.brand,row.category].some(value=>normalize(value??'').includes(term))));
  const pages=Math.ceil(rows.length/10),position=Math.min(page,Math.max(0,pages-1));
  return <Section title="現在庫">
    <Note>登録された商品情報です。金額は1点あたり、期間は集計基準日までを表示します。</Note>
    {report.simulation.stockTotal>all.length&&<Text accessibilityRole="alert" style={s.warning}>現在庫 {report.simulation.stockTotal}件のうち、取得した {all.length}件を表示しています。検索と絞り込みの対象は取得済みの商品だけです。</Text>}
    <TextInput accessibilityLabel="商品名・ブランド・カテゴリー・IDで検索" placeholder="商品名・ブランド・IDで検索" value={query} onChangeText={v=>{setQuery(v);setPage(0);}} autoCorrect={false} style={s.input}/>
    <Choice label="カテゴリー" value={category} choices={[{key:'',label:'全カテゴリー'},...Array.from(new Set(all.map(r=>r.category))).map(v=>({key:v,label:v}))]} onChange={v=>{setCategory(v);setPage(0);}}/>
    <Note>{rows.length}件</Note>
    {!rows.length&&<Note>この条件に一致する現在庫はありません。</Note>}
    {rows.slice(position*10,position*10+10).map((row,index)=><View key={row.id+'-'+index} style={s.card}>
      <Text style={s.subheading}>{row.name}</Text><Note>{row.brand||'ブランド未記録'} ／ {row.category} ／ {row.id}</Note>
      <Values rows={[["数量",row.quantity==null?'未記録':number(row.quantity,'点')],["仕入原価",row.cost==null?'未記録':amount(row.cost)],["現在の販売価格",row.currentPrice==null?'未記録':amount(row.currentPrice)],["仕入日",row.purchaseDate??'未記録'],["販売開始日",row.saleStartDate??'未記録'],["仕入からの保管期間",row.ageMonths==null?'仕入日未記録':number(row.ageMonths,'か月')],["販売開始からの期間",row.saleAgeMonths==null?'開始日未記録':number(row.saleAgeMonths,'か月')]]}/>
    </View>)}
    <Pager page={position} pages={pages} onChange={setPage}/>
  </Section>;
}

const missingLabels:Record<string,string>={purchaseDate:'仕入日',saleStartDate:'販売開始日',saleEndDate:'販売終了日',purchaseCost:'仕入原価',saleDate:'販売日',salePrice:'実売価格',fee:'販売手数料',shipping:'会社負担配送費',maintenance:'整備費',currentPrice:'現在の販売価格',quantity:'数量',brand:'ブランド',channel:'販売チャネル'};
const excludedLabels:Record<string,string>={rugs:'ラグ・カーペット',unclassified:'カテゴリー未分類',unknownStatus:'在庫状況不明',missingQuantity:'数量不明',futurePurchase:'基準日後の仕入れ',invalidDates:'販売日が仕入日より前'};
function Validation({report}:{report:TurnoverReport}) {
  const {history}=report;
  return <View style={s.stack}>
    <Section title="使用した自社実績"><Values rows={[["取り込んだ明細",number(history.coverage.inputRows,'件')],["分析対象の明細",number(history.coverage.analyzedRows,'件')],["分析対象数量",number(history.coverage.analyzedUnits,'点')],["販売済",number(history.coverage.soldUnits,'点')],["未販売",number(history.coverage.stockUnits,'点')]]}/></Section>
    <Section title="項目の不足・対象外"><Note>欠損数量です。数量不明は1点に換算せず対象外の明細数に含めます。</Note><Values rows={Object.entries(history.missing).map(([key,value])=>[missingLabels[key]||key,number(value,'点')])}/><Text style={s.subheading}>対象外・日付不整合の明細数</Text><Values rows={Object.entries(history.excluded).map(([key,value])=>[excludedLabels[key]||key,number(value,'件')])}/><Note>支出額の記録が欠ける商品は実質利益を未算出とします。</Note></Section>
    <Section title="集計方法">
      <Note>販売期間は販売開始日から販売終了日までを測り、開始日欠損を仕入日で補いません。開始日欠損・不正日付は平均・中央値から除き、終了日不明の成約は月別集計から除きます。</Note>
      <Note>粗利益は実売額から仕入原価を引きます。実質商品利益はさらに販売手数料、会社負担配送費、整備費、配賦保管費を控除します。未販売在庫もそれまでの整備費・配賦保管費を計上します。</Note>
    </Section>
  </View>;
}

const s=StyleSheet.create({
  topLine:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},tab:{flex:1,minHeight:44,paddingVertical:10,paddingHorizontal:2,borderWidth:1,borderColor:colors.border,borderRadius:8,alignItems:'center',justifyContent:'center'},tabText:{fontSize:11,lineHeight:18,color:'#264e47',textAlign:'center'},filterButton:{minHeight:44,paddingHorizontal:8,justifyContent:'center'},durationRow:{flexDirection:'row',gap:12},durationCell:{flex:1,gap:2},durationValue:{fontSize:22,lineHeight:30,fontWeight:'700',color:colors.text,fontVariant:['tabular-nums']},screen:{flex:1,backgroundColor:colors.paper},body:{padding:12,paddingBottom:36,gap:8,width:'100%',maxWidth:800,alignSelf:'center'},title:{fontSize:18,fontWeight:'700',color:colors.text},heading:{fontSize:17,fontWeight:'700',color:colors.text},section:{gap:12,padding:14,borderWidth:1,borderColor:colors.border,borderRadius:12,backgroundColor:'white'},note:{fontSize:13,lineHeight:21,color:'#526359'},label:{fontSize:13,lineHeight:20,color:'#526359',flexShrink:1},value:{fontSize:14,lineHeight:22,color:colors.text,fontWeight:'600',textAlign:'right',flexShrink:1,fontVariant:['tabular-nums']},valueRow:{flexDirection:'row',justifyContent:'space-between',gap:12,paddingVertical:8,borderBottomWidth:1,borderColor:colors.border},button:{minHeight:44,paddingHorizontal:12,paddingVertical:11,borderWidth:1,borderColor:colors.border,borderRadius:8,justifyContent:'center',alignItems:'center',marginVertical:3},buttonText:{fontSize:14,lineHeight:20,color:'#264e47',textAlign:'center'},selected:{backgroundColor:'#264e47',borderColor:'#264e47'},selectedText:{color:'white',fontWeight:'700'},disabled:{opacity:.4},tabs:{flexDirection:'row',gap:4},shade:{flex:1,backgroundColor:'#0005',justifyContent:'flex-end'},sheet:{maxHeight:'80%',padding:20,paddingBottom:30,gap:12,borderTopLeftRadius:20,borderTopRightRadius:20,backgroundColor:'white'},pager:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},warning:{fontSize:14,lineHeight:22,color:'#8b3c16',padding:12,backgroundColor:'#fff3df',borderRadius:8},loading:{flexDirection:'row',alignItems:'center',gap:10},input:{minHeight:48,borderWidth:1,borderColor:colors.border,borderRadius:8,padding:12,fontSize:16,color:colors.text},card:{padding:12,borderRadius:8,backgroundColor:colors.surface,gap:8},subheading:{fontSize:15,fontWeight:'700',lineHeight:23,color:colors.text},stack:{gap:12},
});

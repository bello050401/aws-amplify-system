import {MonthlySalesGoals,type MonthlyGoalsPorts} from './MonthlySalesGoals';
import {TurnoverScreen,type TurnoverScreenProps} from './TurnoverScreen';
import {disposalSummaryLabel} from '../../../lib/inventory/disposalSummary';
import React,{useEffect,useRef,useState} from "react";
import {ActivityIndicator,Modal,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {SalesSummaryView} from "../../../lib/inventory/salesViewTypes";
import {nowInJst,shiftYearMonth,formatJstDateTime,type SalesTargetItem} from "../../../lib/inventory/sales";
import {DailyPurchaseCosts} from "./DailyPurchaseCosts";
import {SalesTrendPanel} from "./SalesTrendChart";
import {colors} from "./theme";
import {InventoryValueScreen} from './InventoryValueScreen';
import {NativeAnalysis,type NativeAnalysisProps} from './NativeAnalysis';
import {analysisRequest,jstDay,TABS,type AnalysisState} from '../../../lib/inventory/analysisUi/model';
import {useAnalysis} from '../../../lib/inventory/analysisUi/useAnalysis';
import {inventoryComparisonSelection} from '../../../lib/inventory/analysisUi/inventoryComparisonSelection';
import type {InventoryValueView} from '../../../lib/inventory/inventoryValue';
export interface SalesResponse {combined?:number|null;pendingUnavailable?:boolean;view:SalesSummaryView;forecast:null|{averageDailySales:number;projectedMonthEndSales:number;month:number;today:number;totalDaysInMonth:number};forecastUnavailable:boolean;items?:SalesTargetItem[]}
interface SalesProps {
  navigationRevision?:number;
  loadTurnover?:TurnoverScreenProps['load'];
  openTurnoverDetails?:TurnoverScreenProps['openDetails'];
  recalculateSales?: (signal?:AbortSignal)=>Promise<void>;
  load:(year:number,month:number,items?:boolean)=>Promise<SalesResponse>;
  loadInventoryValue?:(month?:string)=>Promise<InventoryValueView>;
  analysis?:NativeAnalysisProps['ports'];
  monthlyGoals?:MonthlyGoalsPorts;
  analysisState:AnalysisState;
  today?:string;
  onAnalysisChange:(change:Partial<AnalysisState>)=>void;
  offline:boolean;
  onOpen:(id:string)=>void;
  canIssueDocuments?:boolean;
  renderSaleOperation?:(operation:"purchases"|"invoice",close:()=>void)=>React.ReactNode;
  legacyMonth:{year:number;month:number};
  onLegacyMonthChange:(month:{year:number;month:number})=>void;
}
export function SalesScreen(props:SalesProps) {
  const {analysisState:state,onAnalysisChange} = props;
  const today = props.today ?? jstDay();
  const change = onAnalysisChange;
  const [turnoverSelected,setTurnoverSelected]=useState(false);
  useEffect(()=>{setTurnoverSelected(false);},[props.navigationRevision]);
  const turnoverOpen=turnoverSelected&&!!props.loadTurnover;
  const activeTab=turnoverOpen?'turnover':state.tab;
  const read = useAnalysis(props.analysis?.load,activeTab === 'inventory' && !state.slice ? analysisRequest(state,today) : null,!props.offline);
  const comparisonSelection = inventoryComparisonSelection(state,read.data,today);
  const historicalRead = useAnalysis(props.analysis?.load,activeTab==='inventory' && !state.slice && read.data?.status==='ok' ? comparisonSelection.request : null,!props.offline);
  const workflowComparison = comparisonSelection.request ? {day:comparisonSelection.day!,prior:historicalRead.data?.status==='ok'?historicalRead.data.inventoryValue:null,status:!historicalRead.data?'loading' as const:historicalRead.data.status==='ok'?undefined:historicalRead.data.status} : undefined;
  const inventoryView = read.data?.status === 'ok'
    ? {status:'ok' as const,value:{...read.data.inventoryValue,month:state.inventoryMonth || undefined}}
    : undefined;
  const renderAnalysis = () => <NativeAnalysis
    state={state} change={change} ports={props.analysis} offline={props.offline}
    onOpen={props.onOpen} today={today} inventoryRead={state.tab === 'inventory' ? read : undefined} historicalRead={state.tab==='inventory'?historicalRead:undefined}/>;
  const navigation = <View style={s.tabs} accessibilityLabel="売上・在庫の切り替え">
      {TABS.map(({key,label})=><Pressable key={key} accessibilityRole="tab" accessibilityLabel={label} aria-selected={activeTab===key} accessibilityState={{selected:activeTab===key}}
        onPress={()=>{setTurnoverSelected(false);if(key!==state.tab) change({tab:key,slice:null});}} style={[s.tab,activeTab===key&&s.tabActive]}>
        <Text style={[s.tabText,activeTab===key&&s.tabTextActive]}>{label}</Text>
      </Pressable>)}
      {props.loadTurnover&&<Pressable accessibilityRole="tab" accessibilityLabel="在庫回転・収益分析" aria-selected={turnoverOpen} accessibilityState={{selected:turnoverOpen}}
        onPress={()=>setTurnoverSelected(true)} style={[s.tab,turnoverOpen&&s.tabActive]}><Text style={[s.tabText,turnoverOpen&&s.tabTextActive]}>在庫回転</Text></Pressable>}
    </View>;
  return <View style={{flex:1,backgroundColor:'white'}}>
    <View style={[s.screen,activeTab !== 'sales' && {display:'none'}]} accessibilityElementsHidden={activeTab!=='sales'}>
      <SalesSummaryScreen {...props} navigation={navigation}/>
    </View>
    {turnoverOpen&&props.loadTurnover ? <TurnoverScreen header={navigation} openDetails={props.openTurnoverDetails} load={props.loadTurnover} offline={props.offline}/> : state.tab === 'sales' ? null
      : state.tab === 'inventory' && props.loadInventoryValue && !state.slice
        ? <InventoryValueScreen header={navigation} load={props.loadInventoryValue} offline={props.offline} month={state.inventoryMonth || undefined}
            setMonth={inventoryMonth=>change({inventoryMonth:inventoryMonth??'',slice:null})} analysis={renderAnalysis()} analysisView={inventoryView} comparison={workflowComparison}/>
        : <ScrollView key={state.tab} contentContainerStyle={s.body}>{navigation}{renderAnalysis()}</ScrollView>}
  </View>;
}
function SalesSummaryScreen({recalculateSales,monthlyGoals,load,offline,onOpen,legacyMonth:month,onLegacyMonthChange:setMonth,analysis,analysisState,onAnalysisChange,today:analysisToday,navigation}:SalesProps & {navigation:React.ReactNode}){
  const today=nowInJst(new Date());
  const [data,setData]=useState<SalesResponse|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  const version=useRef(0);
  const refreshFlight=useRef<AbortController|null>(null);
  const latestRefresh=useRef<(preserve?:boolean)=>Promise<void>>(async()=>{});
  const [recalculating,setRecalculating]=useState(false);
  const [refreshMessage,setRefreshMessage]=useState('');
  const [refreshFailed,setRefreshFailed]=useState(false);
  useEffect(()=>()=>{refreshFlight.current?.abort();},[]);
  const recalculate=async()=>{
    if(!recalculateSales||offline||refreshFlight.current)return;
    const controller=new AbortController();refreshFlight.current=controller;
    setRecalculating(true);setRefreshMessage('');setRefreshFailed(false);
    try {
      await recalculateSales(controller.signal);
      if(controller.signal.aborted)return;
      await latestRefresh.current(true);
      if(!controller.signal.aborted)setRefreshMessage('再集計が完了しました。');
    }catch(e){if(!controller.signal.aborted){setRefreshFailed(true);setRefreshMessage(e instanceof Error?e.message:'再集計を確認できませんでした。再度お試しください。');}}
    finally{if(refreshFlight.current===controller)refreshFlight.current=null;if(!controller.signal.aborted)setRecalculating(false);}
  };
  const [picker,setPicker]=useState(false);const [pickYear,setPickYear]=useState(today.year);
  const refresh=async(preserve=false)=>{const attempt=++version.current;setError("");if(!preserve)setData(null);if(offline){setBusy(false);setError("【圏外です】売上は通信できる状態で確認してください。");if(preserve)throw Error("集計は完了しましたが、圏外のため最新の売上を表示できません。通信復旧後に再読み込みしてください。");return;}setBusy(true);
    try{const value=await load(month.year,month.month);if(attempt===version.current)setData(value);}catch{if(attempt===version.current)setError("売上を取得できませんでした。再読み込みしてください。");if(preserve)throw Error("集計は完了しましたが、最新の売上を表示できませんでした。再読み込みしてください。");}finally{if(attempt===version.current)setBusy(false);}};
  latestRefresh.current=refresh;
  useEffect(()=>{void refresh();return()=>{version.current++;};},[month.year,month.month,offline,load]);
  const yen=(n:number)=>"¥"+Math.round(n).toLocaleString("ja-JP");
  const loaded = !offline && data?.view.year===month.year && data.view.month===month.month ? data : null;
  const view=loaded?.view;
  const totals=view?.totals;const change=(delta:number)=>setMonth(shiftYearMonth(month.year,month.month,delta));
  const pendingPayment=view?.pendingPaymentSummary;
  const pendingValue=pendingPayment && pendingPayment.count>pendingPayment.unknownPriceCount ? yen(pendingPayment.totalSales)
    : pendingPayment?.count===0 ? yen(0) : '—';
  const pendingNote=!pendingPayment?'未集計':pendingPayment.unknownPriceCount>0
    ? '価格未登録'+pendingPayment.unknownPriceCount+'件' : undefined;
  const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={[s.button,disabled&&{opacity:.4}]}><Text style={s.link}>{label}</Text></Pressable>;
  const tile=(label:string,value:string,note?:string)=><View style={[s.tile,value.length>12&&{flexBasis:"100%"}]} key={label}><Text style={s.tileLabel}>{label}</Text><Text style={s.amount} adjustsFontSizeToFit numberOfLines={1}>{value}</Text>{note?<Text style={s.tileLabel}>{note}</Text>:null}</View>;
  return <View style={s.screen}>
    <ScrollView contentContainerStyle={s.body}>
    {navigation}
    <View style={s.controls}>
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="前月" disabled={month.year===2000&&month.month===1} onPress={()=>change(-1)} style={s.arrow}><Ionicons name="chevron-back" size={22} color="#374151"/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={month.year+"年"+month.month+"月を選択"} accessibilityState={{expanded:picker}} onPress={()=>{setPickYear(month.year);setPicker(true);}} style={s.monthButton}><Text style={s.monthTitle}>{month.year}年{month.month}月</Text><Ionicons name="chevron-down" size={17} color="#6b7280"/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="翌月" disabled={month.year===today.year+1&&month.month===12} onPress={()=>change(1)} style={s.arrow}><Ionicons name="chevron-forward" size={22} color="#374151"/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="売上を再読み込み" disabled={busy||offline} onPress={()=>{void refresh();}} style={s.reload}><Ionicons name="refresh-outline" size={21} color="#4b5563"/></Pressable>
      </View>

    </View>

      {busy?<ActivityIndicator accessibilityLabel="売上を読み込み中"/>:null}{error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
      {view&&<>
        {totals&&<View style={s.card}>
          <View style={s.hero}>
            <Text style={s.heroLabel}>売上高</Text>
            <Text style={s.heroValue} adjustsFontSizeToFit numberOfLines={1}>{view.status==="ok"?yen(totals.totalSales):"—"}</Text>
          </View>
          <View style={s.tiles}>
            {tile("粗利益",view.status==="ok"?yen(totals.totalProfit):"—")}
            {tile("原価",view.status==="ok"?yen(totals.totalCost):"—")}
            {tile("販売件数",view.status==="ok"?totals.count+"件":"—")}
            {tile("原価率",view.status==="ok"?totals.costRate.toFixed(1)+"%":"—")}
            {tile("平均販売単価",view.status==="ok"?yen(totals.averageSalePrice):"—")}
          </View>
          <View style={s.tiles}>{tile("入金待ち",pendingValue,pendingNote)}</View>
          {loaded.combined!=null&&<View style={s.combined}><Text style={s.tileLabel}>売上＋未入金</Text><Text style={s.amount}>{yen(loaded.combined)}</Text></View>}
        </View>}
        {!totals&&<View style={s.tiles}>{tile("入金待ち",pendingValue,pendingNote)}</View>}
        <Text style={s.hint}>入金待ち（全期間）</Text>
        <Text style={s.hint}>{view.status==="ok"&&view.aggregateRebuiltAt?"集計："+formatJstDateTime(view.aggregateRebuiltAt)+" JST":view.status==="missing"?"この月は未集計です。売上が0円という意味ではありません。":"集計を取得できませんでした。"}</Text>
      </>}
      {recalculateSales&&<View style={{marginBottom:0,gap:6}}>
        <Pressable accessibilityRole="button" accessibilityLabel="売上を再集計" accessibilityState={{disabled:recalculating||offline,busy:recalculating}} disabled={recalculating||offline} onPress={()=>void recalculate()} style={{minHeight:44,padding:10,borderWidth:1,borderColor:'#b7c6c0',borderRadius:8,alignItems:'center',opacity:offline?0.5:1}}><Text style={{fontWeight:'700',color:'#264e47'}}>{recalculating?'集計中…':'売上を再集計'}</Text></Pressable>
        {recalculating?<Text style={s.hint}>集計中です。完了すると売上が更新されます。</Text>:null}
        {refreshMessage?<Text accessibilityRole={refreshFailed?'alert':undefined} accessibilityLiveRegion="polite" style={refreshFailed?s.error:s.hint}>{refreshMessage}</Text>:null}
      </View>}
      {view&&<>
        {loaded.forecast&&<View style={s.section}><Text style={s.heading}>今月の売上着地予測</Text><View style={s.tiles}>{tile("1日平均売上",yen(loaded.forecast.averageDailySales))}{tile("月末の売上予測",yen(loaded.forecast.projectedMonthEndSales))}</View><Text style={s.hint}>{loaded.forecast.month}月{loaded.forecast.today}日時点 / {loaded.forecast.totalDaysInMonth}日間{loaded.combined!=null?" ・ 売上高＋未入金額（全期間）"+(pendingPayment?.unknownPriceCount?"（価格登録済み分での概算）":""):""}</Text></View>}
        {loaded.pendingUnavailable&&<Text style={s.hint}>未入金額を確認できないため、着地予測は算出できません。</Text>}
        {loaded.forecastUnavailable?<Text style={s.hint}>集計日時を確認できないため、着地予測は算出できません。</Text>:null}
        <Text style={s.note}>{disposalSummaryLabel(view.disposalSummary)}</Text>
        <View style={s.chart}><SalesTrendPanel key={[month.year,month.month,view.aggregateGeneration,view.aggregateRebuiltAt].join("-")} initial={view} read={async(y,m)=>(await load(y,m)).view}/></View>
        {analysisState.tab==='sales' && <NativeAnalysis state={{...analysisState,preset:'month',saleMonth:month.year+'-'+String(month.month).padStart(2,'0')}} change={onAnalysisChange} ports={analysis} offline={offline} onOpen={onOpen} today={analysisToday} salesGeneration={view.aggregateGeneration}/>}
      </>}
      {monthlyGoals&&<MonthlySalesGoals month={month.year+'-'+String(month.month).padStart(2,'0')} offline={offline} ports={monthlyGoals}/>}
      <DailyPurchaseCosts month={month.year+'-'+String(month.month).padStart(2,'0')} load={analysis?.load} offline={offline}/>
    </ScrollView>
    <Modal visible={picker} transparent animationType="slide" onRequestClose={()=>setPicker(false)}>
      <View style={s.shade}><Pressable accessibilityRole="button" accessibilityLabel="年月選択を閉じる" style={StyleSheet.absoluteFill} onPress={()=>setPicker(false)}/>
        <View style={s.dialog}><View style={s.row}><Text style={s.dialogTitle}>年月を選択</Text>{button("閉じる",()=>setPicker(false))}</View>
          <Text style={s.heading}>年を選択</Text>
          <ScrollView style={{maxHeight:144}}><View style={s.pickerGrid}>{Array.from({length:today.year-1998},(_,i)=>today.year+1-i).map(year=><Pressable key={year} accessibilityRole="button" accessibilityLabel={year+"年"} accessibilityState={{selected:pickYear===year}} onPress={()=>setPickYear(year)} style={[s.pickerCell,pickYear===year&&s.selected]}><Text style={[s.pickerText,pickYear===year&&s.white]}>{year}</Text></Pressable>)}</View></ScrollView>
          <Text style={s.heading}>{pickYear}年 — 月を選択</Text>
          <View style={s.pickerGrid}>{Array.from({length:12},(_,i)=>i+1).map(m=><Pressable key={m} accessibilityRole="button" accessibilityLabel={m+"月"} accessibilityState={{selected:pickYear===month.year&&m===month.month}} onPress={()=>{setMonth({year:pickYear,month:m});setPicker(false);}} style={[s.pickerCell,pickYear===month.year&&m===month.month&&s.selected]}><Text style={[s.pickerText,pickYear===month.year&&m===month.month&&s.white]}>{m}月</Text></Pressable>)}</View>
        </View>
      </View>
    </Modal>
  </View>;
}
const s=StyleSheet.create({
  tabs:{flexDirection:'row',padding:4,borderRadius:12,backgroundColor:'#eef2ef'},tab:{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:9},tabActive:{backgroundColor:'white'},tabText:{fontSize:15,fontWeight:'700',color:'#526359'},tabTextActive:{color:'#264e47'},
  screen:{flex:1,backgroundColor:"white"},controls:{paddingHorizontal:0,paddingTop:0,paddingBottom:2,borderBottomWidth:1,borderColor:"#e5e7eb",backgroundColor:"white"},
  row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},arrow:{width:44,height:44,alignItems:"center",justifyContent:"center"},monthButton:{minHeight:44,flex:1,flexDirection:"row",gap:8,alignItems:"center",justifyContent:"center"},monthTitle:{fontSize:20,fontWeight:"700",color:"#111827"},
  selected:{backgroundColor:"#111827"},white:{color:"white"},reload:{height:44,width:44,alignItems:"center",justifyContent:"center"},
  body:{padding:12,gap:10,paddingBottom:30,width:"100%",maxWidth:800,alignSelf:"center"},section:{gap:8},button:{minHeight:44,padding:10,borderWidth:1,borderColor:"#d1d5db",borderRadius:5,alignItems:"center",justifyContent:"center"},link:{color:colors.blue,fontSize:14,lineHeight:21},error:{color:colors.danger,lineHeight:22},hint:{fontSize:12,color:"#6b7280",lineHeight:18},note:{fontSize:11,color:"#6b7280",marginTop:0},heading:{fontSize:16,fontWeight:"700",color:"#6b7280"},amount:{fontSize:18,fontWeight:"700",color:"#111827",fontVariant:["tabular-nums"]},
  card:{borderRadius:16,overflow:"hidden",backgroundColor:"#e1e9e6"},
  hero:{backgroundColor:"#164d43",paddingHorizontal:16,paddingVertical:14,gap:3},
  heroLabel:{fontSize:14,color:"#dcf4ea",fontWeight:"600"},
  heroValue:{fontVariant:["tabular-nums"],fontSize:32,color:"#fff",fontWeight:"700"},
  combined:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:6,padding:12,backgroundColor:"#edf6f2"},
  tiles:{flexDirection:"row",flexWrap:"wrap",gap:1,padding:1,backgroundColor:"#e5e7eb"},tile:{flexBasis:"48%",minWidth:136,flexGrow:1,backgroundColor:"white",paddingHorizontal:10,paddingVertical:11,gap:3},tileLabel:{fontSize:13,color:"#49615c",lineHeight:18},chart:{borderRadius:14,gap:12,borderWidth:1,borderColor:"#e5e7eb",padding:12},
  shade:{flex:1,backgroundColor:"#0005",justifyContent:"flex-end"},dialog:{backgroundColor:"white",padding:20,paddingBottom:30,borderTopLeftRadius:20,borderTopRightRadius:20,gap:12,width:"100%",maxWidth:500,alignSelf:"center"},dialogTitle:{fontSize:18,fontWeight:"700"},pickerGrid:{flexDirection:"row",flexWrap:"wrap",gap:4},pickerCell:{width:"24%",minHeight:44,justifyContent:"center",alignItems:"center",backgroundColor:"#f3f4f6",borderRadius:5},pickerText:{fontSize:16,color:"#374151"}
});

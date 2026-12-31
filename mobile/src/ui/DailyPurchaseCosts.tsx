import React from 'react';
import {ActivityIndicator,Pressable,StyleSheet,Text,View} from 'react-native';
import type {AnalysisPorts} from '../../../lib/inventory/analysisUi/model';
import {useAnalysis} from '../../../lib/inventory/analysisUi/useAnalysis';
import {dailyPurchaseRequest,dailyPurchaseResult,purchaseDisplay} from '../../../lib/inventory/analysisUi/dailyPurchase';
export function DailyPurchaseCosts({month,load,offline=false}:{month:string;load:AnalysisPorts['load']|undefined;offline?:boolean}) {
  const read=useAnalysis(load,dailyPurchaseRequest(month),!offline);
  const result=read.data&&dailyPurchaseResult(month,read.data);
  const total=result?.status==="ok"?result.acquisitionDaily?.total:undefined;
  return <View style={s.panel} accessibilityLabel="日別仕入原価"><Text style={s.heading}>日別仕入原価</Text>
    {!result?<ActivityIndicator accessibilityLabel="仕入集計を読み込み中"/>:result.status!=='ok'?<><Text style={s.hint}>{offline?'通信できる状態で確認してください。':result.status==='missing'?'この月の日別仕入集計は未作成です。':'仕入集計を取得できませんでした。'}</Text><Pressable accessibilityRole="button" disabled={offline} onPress={read.retry} style={s.retry}><Text>再読み込み</Text></Pressable></>:total?<>
      <Text style={s.hint}>{month.replace('-','年')}月 商品仕入{purchaseDisplay(total).label}</Text><Text style={s.total}>{purchaseDisplay(total).total}</Text>
      <Text style={s.hint}>確認済み {purchaseDisplay(total).confirmed}</Text>
      {!!total.provisionalCount&&<Text style={s.warning}>{purchaseDisplay(total).estimate}　登録価格または未登録の落札額を暫定計上。購入数の根拠がない旧記録は登録価格1件分。別記送料は暫定分に含みません。</Text>}
      {!!purchaseDisplay(total).held&&<Text style={s.warning}>{purchaseDisplay(total).held}</Text>}
      <Text style={s.hint}>仕入取引日（JST）で集計・売却済みも含む。備品を除き、仕入明細と日計の重複を除外。確認済みの返品・取消を差し引きます。</Text>
      <Text style={s.hint}>集計対象 {total.records}件 / 数量不明 {total.unknownQuantity}件</Text>
      {result.acquisitionDaily!.unlocatedRecords>0&&<Text style={s.warning}>日付・仕入根拠を確認できず月別に配賦できない元記録が全体で{result.acquisitionDaily!.unlocatedRecords}件あります。合計には含みません。</Text>}
      <View style={s.row}><Text style={s.date}>仕入日</Text><Text style={s.amount}>原価</Text><Text style={s.quantity}>数量</Text></View>
      {result.acquisitionDaily!.points.map(point=><View key={point.date} style={s.row}><Text style={s.date}>{point.date.slice(5).replace('-','/')}</Text><View style={s.amount}><Text style={s.money}>{purchaseDisplay(point).total}</Text>
      {!!point.provisionalCount&&<Text style={s.unknown}>{purchaseDisplay(point).estimate}</Text>}
      {!!purchaseDisplay(point).held&&<Text style={s.unknown}>{purchaseDisplay(point).held}</Text>}</View><View style={s.quantity}><Text style={s.money}>{point.unknownQuantity===point.records?'不明':point.quantity+'点'}</Text>{point.unknownQuantity>0&&point.unknownQuantity<point.records&&<Text style={s.unknown}>＋不明</Text>}</View></View>)}
      {!result.acquisitionDaily!.points.length&&<Text style={s.hint}>この月の確認済み仕入取引はありません。</Text>}
      <Text style={s.hint}>集計日時：{result.metadata.asOf} / 未確認の記録は0円とみなしません。</Text>
    </>:null}
  </View>;
}
const s=StyleSheet.create({panel:{borderWidth:1,borderColor:'#e5e7eb',borderRadius:12,padding:14,gap:10},heading:{fontSize:16,fontWeight:'700',color:'#1f2937'},total:{fontSize:25,fontWeight:'700',fontVariant:['tabular-nums'],color:'#264e47'},hint:{fontSize:11,lineHeight:17,color:'#6b7280'},warning:{fontSize:11,lineHeight:17,color:'#92400e'},row:{flexDirection:'row',alignItems:'center',minHeight:42,borderBottomWidth:1,borderColor:'#f0f1f0',gap:6},date:{width:44,fontSize:13,color:'#374151'},amount:{flex:1,textAlign:'right'},quantity:{width:65,textAlign:'right'},money:{fontSize:13,textAlign:'right',fontVariant:['tabular-nums'],color:'#1f2937'},unknown:{fontSize:10,textAlign:'right',color:'#92400e'},retry:{minHeight:44,justifyContent:'center'}});

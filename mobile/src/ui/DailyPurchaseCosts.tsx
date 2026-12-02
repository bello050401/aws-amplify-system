import React from 'react';
import {ActivityIndicator,Pressable,StyleSheet,Text,View} from 'react-native';
import type {AnalysisPorts} from '../../../lib/inventory/analysisUi/model';
import {useAnalysis} from '../../../lib/inventory/analysisUi/useAnalysis';
import {dailyPurchaseRequest,dailyPurchaseResult,purchaseYen} from '../../../lib/inventory/analysisUi/dailyPurchase';
export function DailyPurchaseCosts({month,load,offline=false}:{month:string;load:AnalysisPorts['load']|undefined;offline?:boolean}) {
  const read=useAnalysis(load,dailyPurchaseRequest(month),!offline);
  const result=read.data&&dailyPurchaseResult(month,read.data);
  return <View style={s.panel} accessibilityLabel="日別仕入原価"><Text style={s.heading}>日別仕入原価</Text>
    {!result?<ActivityIndicator accessibilityLabel="仕入集計を読み込み中"/>:result.status!=='ok'?<><Text style={s.hint}>{offline?'通信できる状態で確認してください。':result.status==='missing'?'この月の日別仕入集計は未作成です。':'仕入集計を取得できませんでした。'}</Text><Pressable accessibilityRole="button" disabled={offline} onPress={read.retry} style={s.retry}><Text>再読み込み</Text></Pressable></>:<>
      <Text style={s.hint}>{month.replace('-','年')}月 合計{result.summary.unknown.amount>0||result.acquisitionDaily!.unlocatedRecords>0?'（確認できた分）':''}</Text><Text style={s.total}>{result.summary.records>0&&result.summary.unknown.amount===result.summary.records?'不明':purchaseYen(result.summary.amount)}</Text>
      <Text style={s.hint}>仕入取引日（JST）で集計・売却済みも含む。返品・取消は差引。購入原価は取込元の仕入総額、手入力は購入単価×仕入数量。</Text>
      <Text style={s.hint}>集計対象 {result.summary.records}件 / 原価不明 {result.summary.unknown.amount}件 / 数量不明 {result.summary.unknown.quantity}件</Text>
      {result.acquisitionDaily!.unlocatedRecords>0&&<Text style={s.warning}>日付・仕入根拠を確認できず月別に配賦できない元記録が全体で{result.acquisitionDaily!.unlocatedRecords}件あります。合計には含みません。</Text>}
      <View style={s.row}><Text style={s.date}>仕入日</Text><Text style={s.amount}>原価</Text><Text style={s.quantity}>数量</Text></View>
      {result.acquisitionDaily!.points.map(point=><View key={point.date} style={s.row}><Text style={s.date}>{point.date.slice(5).replace('-','/')}</Text><View style={s.amount}><Text style={s.money}>{point.unknownAmount===point.records?'不明':purchaseYen(point.amount)}</Text>{point.unknownAmount>0&&point.unknownAmount<point.records&&<Text style={s.unknown}>＋原価不明{point.unknownAmount}件</Text>}</View><View style={s.quantity}><Text style={s.money}>{point.unknownQuantity===point.records?'不明':point.quantity+'点'}</Text>{point.unknownQuantity>0&&point.unknownQuantity<point.records&&<Text style={s.unknown}>＋不明</Text>}</View></View>)}
      {!result.acquisitionDaily!.points.length&&<Text style={s.hint}>この月の確認済み仕入取引はありません。</Text>}
      <Text style={s.hint}>集計日時：{result.metadata.asOf} / 未確認の記録は0円とみなしません。</Text>
    </>}
  </View>;
}
const s=StyleSheet.create({panel:{borderWidth:1,borderColor:'#e5e7eb',borderRadius:12,padding:14,gap:10},heading:{fontSize:16,fontWeight:'700',color:'#1f2937'},total:{fontSize:25,fontWeight:'700',fontVariant:['tabular-nums'],color:'#264e47'},hint:{fontSize:11,lineHeight:17,color:'#6b7280'},warning:{fontSize:11,lineHeight:17,color:'#92400e'},row:{flexDirection:'row',alignItems:'center',minHeight:42,borderBottomWidth:1,borderColor:'#f0f1f0',gap:6},date:{width:44,fontSize:13,color:'#374151'},amount:{flex:1,textAlign:'right'},quantity:{width:65,textAlign:'right'},money:{fontSize:13,textAlign:'right',fontVariant:['tabular-nums'],color:'#1f2937'},unknown:{fontSize:10,textAlign:'right',color:'#92400e'},retry:{minHeight:44,justifyContent:'center'}});

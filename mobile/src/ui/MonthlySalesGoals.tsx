import React,{useEffect,useState} from 'react';
import {View,Text,TextInput,Pressable} from 'react-native';
import {calculateGoals,emptyGoals,goalFields,goalLabels,goalUnits,parseGoalNumber,type GoalField,type MonthlyGoals} from '../../../lib/inventory/monthlyGoals';
export interface MonthlyGoalsPorts {
  load:(month:string)=>Promise<{month:string;revision:number;goals:MonthlyGoals|null;canManage:boolean}>;
  save:(month:string,expectedRevision:number,goals:MonthlyGoals)=>Promise<{revision:number;goals:MonthlyGoals}>;
}
export function MonthlySalesGoals(props:{month:string;offline:boolean;ports:MonthlyGoalsPorts}) {return <GoalForm key={props.month} {...props}/>;}
function GoalForm({month,offline,ports}:{month:string;offline:boolean;ports:MonthlyGoalsPorts}) {
  const [goals,setGoals]=useState(emptyGoals),[revision,setRevision]=useState(0),[allowed,setAllowed]=useState(false);
  const [raw,setRaw]=useState<Record<GoalField,string>>({sales:'',costRate:'',months:'',inventory:''});
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[retry,setRetry]=useState(0);
  const result=calculateGoals(goals);
  useEffect(()=>{let active=true;setReady(false);if(offline){setMessage('通信できる状態で目標を確認してください。');return;}
    void ports.load(month).then(value=>{if(!active)return;const next=value.goals??emptyGoals();setGoals(next);setRevision(value.revision);setAllowed(value.canManage);setRaw(Object.fromEntries(goalFields.map(k=>[k,next.inputs[k]===null?'':String(next.inputs[k])])) as Record<GoalField,string>);setReady(true);setMessage(value.goals?'保存済みの目標です。':'この月の目標は未設定です。');}).catch(()=>{if(active)setMessage('目標を読み込めませんでした。再読込してください。');});return()=>{active=false;};
  },[month,offline,ports,retry]);
  const disabled=!ready||offline||busy||!allowed;
  function derive(field:GoalField){const next={...result.values,[field]:null};setGoals({derived:field,inputs:next});setRaw(Object.fromEntries(goalFields.map(k=>[k,next[k]===null?'':String(next[k])])) as Record<GoalField,string>);setMessage('未保存の変更があります。');}
  async function save(){setBusy(true);try{const value=await ports.save(month,revision,goals);setRevision(value.revision);setMessage('保存しました。PC・iPhoneで共有されます。');}catch(error){setReady(false);setMessage(error instanceof Error?error.message:'保存結果を確認できません。再読込してください。');}finally{setBusy(false);}}
  return <View style={{padding:16,gap:12,borderColor:'#e5e7eb',borderWidth:1,borderRadius:12,backgroundColor:'white'}}>
    <Text style={{fontWeight:'700',fontSize:16}}>今月の目標設定　{month}</Text>
    <Text style={{fontSize:12,color:'#6b7280'}}>3項目を入力すると残りの1項目を自動計算します。適正在庫 = 月商 × 原価率 × 在庫回転月数</Text>
    <Text style={{fontSize:12}}>自動計算する項目</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{goalFields.map(k=><Pressable key={k} accessibilityRole="radio" accessibilityState={{checked:goals.derived===k,disabled}} disabled={disabled} onPress={()=>derive(k)} style={{minHeight:44,padding:10,borderWidth:1,borderRadius:8,borderColor:goals.derived===k?'#2563eb':'#d1d5db',backgroundColor:goals.derived===k?'#eff6ff':'white'}}><Text>{goalLabels[k]}</Text></Pressable>)}</View>
    {goalFields.map(k=><View key={k} style={{gap:4}}><Text style={{fontSize:13}}>{goalLabels[k]}（{goalUnits[k]}）</Text>{k===goals.derived?<Text accessibilityLiveRegion="polite" style={{padding:12,backgroundColor:'#eff6ff',fontWeight:'700',fontSize:18}}>{result.values[k]===null?'—':result.values[k]!.toLocaleString('ja-JP',{maximumFractionDigits:2})}　自動計算</Text>:<TextInput accessibilityLabel={goalLabels[k]} value={raw[k]} editable={!disabled} keyboardType="decimal-pad" placeholder="未入力" style={{minHeight:44,borderWidth:1,borderColor:'#d1d5db',borderRadius:8,padding:12,fontSize:16}} onChangeText={text=>{setRaw(prev=>({...prev,[k]:text}));setGoals(prev=>({...prev,inputs:{...prev.inputs,[k]:parseGoalNumber(text)}}));setMessage('未保存の変更があります。');}}/>}</View>)}
    {ready&&result.error?<Text style={{fontSize:12,color:'#92400e'}}>{result.error}</Text>:null}
    {allowed?<Pressable accessibilityRole="button" disabled={disabled||!!result.error} onPress={()=>void save()} style={{minHeight:44,padding:12,borderRadius:8,backgroundColor:disabled||result.error?'#9ca3af':'#111827'}}><Text style={{color:'white',textAlign:'center',fontWeight:'700'}}>この月の目標を保存</Text></Pressable>:null}
    <Text accessibilityLiveRegion="polite" style={{fontSize:12,color:'#4b5563'}}>{message}</Text>
    <Pressable accessibilityRole="button" disabled={busy||offline} onPress={()=>setRetry(n=>n+1)} style={{padding:12,minHeight:44}}><Text style={{color:'#1d4ed8'}}>目標を再読込</Text></Pressable>
  </View>;
}

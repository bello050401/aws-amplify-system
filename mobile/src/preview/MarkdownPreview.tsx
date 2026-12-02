import React,{useMemo,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {MarkdownScreen} from '../ui/MarkdownScreen';
import {MarkdownController,type MarkdownPorts} from '../domain/markdown';
import {MARKDOWN_CHANNELS,type MarkdownJob,type MarkdownRow} from '../../../lib/listing/markdown';
import {photoPreviewImage} from './fixture';
export function MarkdownPreview(){
 const success=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('markdown-result')==='success';
 const [open,setOpen]=useState(false),[offline,setOffline]=useState(false);
 const ports=useMemo(()=>createMarkdownPreviewPorts(success),[]);
 const controller=useMemo(()=>new MarkdownController(ports),[ports]);
 return <SafeAreaView style={{flex:1,backgroundColor:'#F8F6F1'}}><View style={{padding:8,gap:8}}><Text>操作確認用・実EC価格は変更しません</Text><Pressable accessibilityRole="button" onPress={()=>setOffline(v=>!v)}><Text>{offline?'通信を戻す':'圏外を試す'}</Text></Pressable></View>{open?<MarkdownScreen ports={ports} controller={controller} offline={offline} onClose={()=>setOpen(false)}/>:<View style={{padding:24}}><Text style={{fontSize:22,marginBottom:24}}>HOME</Text><Pressable accessibilityRole="button" accessibilityLabel="値下げ" onPress={()=>setOpen(true)} style={{minHeight:70,padding:20,backgroundColor:'#263D3C',borderRadius:16}}><Text style={{color:'white',fontSize:20}}>値下げ</Text></Pressable></View>}</SafeAreaView>;
}

export function createMarkdownPreviewPorts(success=false):MarkdownPorts{
  let jobs:MarkdownJob[]=[];
  const items:MarkdownRow[]=Array.from({length:4},(_,i)=>({id:'markdown-'+i,displayId:'BELLO-'+(i+1),name:i===0?'カリモク家具 オーク無垢材 ダイニングチェア 2脚セット 長い商品タイトルも全文を確認できる値下げ一覧の表示見本':`値下げ確認用 ダイニング家具 ${i+1}`,updatedAt:'v1',imageUrl:i===0?photoPreviewImage('ダイニングチェア','#9b6b53'):null,purchaseAmount:i===2?null:10000,shipping:1000,totalCost:i===2?null:11000,sellingDays:30+i*11,quantity:1,saleStartDate:'2026-10-01',alreadyWholesale:false,eligible:i!==3,blockReason:i===3?'現在価格が古いため変更できません。最新情報を確認してください。':undefined,channels:{YAHOO:{currentPrice:20000+i*1000,active:true,listingId:'yahoo-'+i},BASE:{currentPrice:22000+i*1000,active:true,listingId:'base-'+i},MERCARI_SHOPS:{currentPrice:23000+i*1000,active:true,listingId:'mercari-'+i}}}));
  return {newMutationId:()=>`fixture-${Date.now()}`,load:async()=>({items,canEdit:true,checkedAt:'2026-11-28 15:00',snapshotVersion:'fixture-v1',unlinkedCount:1,ambiguousCount:1,warnings:[]}),queue:async request=>{await new Promise(r=>setTimeout(r,500));const job:MarkdownJob={id:request.mutationId,status:'queued',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),items:request.items.map(item=>({id:item.id,name:items.find(i=>i.id===item.id)!.name,channels:MARKDOWN_CHANNELS.map(channel=>({channel,currentPrice:items.find(i=>i.id===item.id)!.channels[channel].currentPrice,newPrice:item.yahooPrice+(channel==='BASE'?2000:channel==='MERCARI_SHOPS'?3000:0),status:'queued'}))}))};jobs=[job,...jobs];return job;},jobs:async()=>jobs,status:async id=>{jobs=jobs.map(job=>job.id!==id?job:{...job,status:success?'complete':'attention',items:job.items.map(item=>({...item,channels:item.channels.map((c,i)=>({...c,status:success?'succeeded':i===0?'succeeded':i===1?'failed':'unknown',message:success||i===0?'価格変更を確認しました。':i===1?'競合のため変更していません。':'通信結果が不明です。再実行せず確認してください。'}))}))});return jobs.find(j=>j.id===id)??null;}};
}

import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {WholesaleListPorts} from '../../../lib/inventory/wholesaleList';
import {WholesalePdfScreen} from './WholesalePdfScreen';

export function PartnerCatalogScreen({ports,offline,onClose}:{ports:{wholesaleList?:WholesaleListPorts};offline:boolean;onClose():void}) {
 const [mode,setMode]=useState<'menu'|'wholesale'|'catalog'>('menu');
 const pdf=ports.wholesaleList;
 if(mode!=='menu'&&pdf) return <WholesalePdfScreen ports={pdf} offline={offline} scope={mode==='catalog'?'catalog':undefined} onClose={()=>setMode('menu')}/>;
 return <View style={styles.menu}>
  <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}><Text style={styles.label}>ホームへ戻る</Text></Pressable>
  <Text style={styles.heading}>社外共有</Text>
  {pdf&&<>
   <Pressable accessibilityRole="button" onPress={()=>setMode('wholesale')} style={styles.button}><Text style={styles.label}>① 業者間リストをPDFにする</Text></Pressable>
   <Pressable accessibilityRole="button" onPress={()=>setMode('catalog')} style={styles.button}><Text style={styles.label}>② PDF作成</Text></Pressable>
  </>}
 </View>;
}

const styles=StyleSheet.create({
 menu:{flex:1,padding:16,gap:16},
 button:{minHeight:44,padding:12,borderRadius:10,borderWidth:1,borderColor:'#AABAB0',backgroundColor:'white',alignItems:'center',justifyContent:'center'},
 label:{color:'#214C3C',fontWeight:'700'},
 heading:{color:'#214C3C',fontWeight:'700',fontSize:20},
});

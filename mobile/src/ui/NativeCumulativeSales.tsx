import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Line, Path, Rect, Text as SvgText} from 'react-native-svg';

type Amount = number | null;
type Props = import('../../../lib/inventory/analysis/types').MonthlyCumulativeSales;

const colors = ['#1d62b8', '#bf660d', '#217547', '#8252a0', '#bc4445', '#757c82'];
const money = (value: Amount) => value === null ? '―' : value.toLocaleString('ja-JP') + '円';
const signed = (value: Amount, percent = false) => value === null ? '―' :
  (value > 0 ? '+' : '') + (percent ? value.toFixed(1) + '%' : money(value));
const tint = (value: Amount) => value === null || value === 0 ? '#263c35' : value > 0 ? '#217547' : '#bd3434';

export function NativeCumulativeSales({months, day, current, prior, difference, rate, average}: Props) {
  const [width, setWidth] = useState(320);
  const [selected, setSelected] = useState(day);
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = months.map((m, i) => ({...m, color:colors[i], i})).filter(m => !hidden.includes(m.label));
  const amounts = visible.flatMap(m => m.values.filter((v): v is number => v !== null));
  const min = Math.min(0, ...amounts), max = Math.max(0, ...amounts);
  const raw = Math.max(1,(max-min)/4), power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1,2,5,10].find(n => n*power >= raw) ?? 10)*power;
  const bottom = Math.floor(min/step)*step, top = Math.max(bottom+step,Math.ceil(max/step)*step);
  const ticks = Array.from({length:1+Math.round((top-bottom)/step)},(_,i)=>bottom+i*step);
  const left=66, right=width-16, x=(d:number)=>left+(right-left)*(d-1)/30;
  const y=(amount:number)=>168-(amount-bottom)/(top-bottom)*152;
  const axisDays = width < 450 ? [1,5,10,15,20,25,31] : [1,4,7,10,13,16,19,22,25,28,31];
  const available = months.slice(1).filter(m=>m.values[day-1]!=null).length;
  const stats = [
    ['当月累計売上',money(current)], ['前月同日累計売上',money(prior)],
    ['前月同日比',signed(difference),tint(difference)], ['前月同日増減率',signed(rate,true),tint(rate)],
    ['過去5ヶ月同日平均'+(available<5?'（'+available+'/5ヶ月）':''),money(average)],
  ];
  const toggle = (name:string) => setHidden(previous=>previous.includes(name) ? previous.filter(v=>v!==name) : [...previous,name]);
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>月別累計売上推移</Text>
    <View style={s.wrap}>{stats.map(([label,value,color])=><View key={label} style={s.stat}>
      <Text style={s.note}>{label}</Text><Text style={[s.value,{color:color??'#263c35'}]}>{value}</Text>
    </View>)}</View>
    <View style={s.wrap}>{months.map((m,i)=><Pressable key={m.label} accessibilityRole="button"
      accessibilityState={{selected:!hidden.includes(m.label)}} onPress={()=>toggle(m.label)}
      style={[s.button,{opacity:hidden.includes(m.label)?.5:1}]}>
      <Text style={{color:colors[i],fontWeight:'700'}}>━ </Text><Text>{m.label}</Text>
    </Pressable>)}</View>
    <View onLayout={e=>setWidth(Math.max(140,Math.floor(e.nativeEvent.layout.width)))}>
      <Svg width="100%" height={196} viewBox={`0 0 ${width} 196`} accessibilityLabel="日別の累計売上">
        {ticks.map(n=><React.Fragment key={n}><Line x1={left} x2={right} y1={y(n)} y2={y(n)} stroke="#e0e8e2"/>
          <SvgText x={left-5} y={y(n)+4} textAnchor="end" fontSize={11}>{Math.abs(n)>=10000 ? (n/10000)+'万円' : n+'円'}</SvgText></React.Fragment>)}
        {axisDays.map(d=><SvgText key={d} x={x(d)} y={189} textAnchor="middle" fontSize={11}>{d}日</SvgText>)}
        <Line x1={x(selected)} x2={x(selected)} y1={12} y2={168} stroke="#809188" strokeDasharray="3 3"/>
        {visible.slice().reverse().map(m=>{
          let path='', contiguous=false;
          m.values.forEach((v,i)=>{if(v===null){contiguous=false;return;}path+=(contiguous?' L':' M')+x(i+1)+' '+y(v);contiguous=true;});
          return <React.Fragment key={m.label}>{path&&<Path d={path} fill="none" stroke={m.color} strokeWidth={m.i===0?3.5:1.7}/>}
            {m.values.map((v,i)=>v!==null&&(i===selected-1||(m.values[i-1]==null&&m.values[i+1]==null))?
              <Circle key={i} cx={x(i+1)} cy={y(v)} r={3} fill={m.color}/>:null)}</React.Fragment>;
        })}
        {Array.from({length:31},(_,i)=><Rect key={i} x={x(i+1)-(right-left)/60} y={0} width={(right-left)/30} height={196}
          fill="transparent" onPress={()=>setSelected(i+1)}/>)}
      </Svg>
    </View>
    <View style={s.nav}><Pressable accessibilityRole="button" disabled={selected===1} onPress={()=>setSelected(selected-1)} style={s.button}><Text>前の日</Text></Pressable>
      <Text style={s.label}>{selected}日時点の累計売上</Text>
      <Pressable accessibilityRole="button" disabled={selected===31} onPress={()=>setSelected(selected+1)} style={s.button}><Text>次の日</Text></Pressable></View>
    {months.map((m,i)=><View key={m.label} style={s.row}><Text style={{color:colors[i]}}>{m.label}</Text>
      <Text style={s.label}>{money(m.values[selected-1]??null)}</Text></View>)}
  </View>;
}
const s=StyleSheet.create({
  card:{padding:12,gap:10,borderRadius:15,borderWidth:1,borderColor:'#e0e8e2',backgroundColor:'#fff'},
  title:{fontSize:17,fontWeight:'700',color:'#263c35'},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
  stat:{width:'47%',paddingVertical:4},note:{fontSize:12,color:'#526359'},value:{fontSize:17,fontWeight:'700',fontVariant:['tabular-nums']},
  button:{flexDirection:'row',alignItems:'center',justifyContent:'center',minHeight:44,paddingHorizontal:6},
  nav:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},row:{flexDirection:'row',justifyContent:'space-between'},
  label:{color:'#263c35',fontWeight:'600',fontVariant:['tabular-nums']},
});

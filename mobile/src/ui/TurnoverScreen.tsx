import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Modal,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import type {TurnoverReport} from '../../../lib/inventory/turnover/reportTypes';
import {colors} from './theme';

export interface TurnoverScreenProps {load:(signal?:AbortSignal)=>Promise<TurnoverReport>;offline:boolean;openDetails?:()=>Promise<void>}
const amount=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?'¥'+Math.round(n).toLocaleString('ja-JP'):'未算出';
const number=(n:number|null|undefined,unit='')=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('ja-JP',{maximumFractionDigits:1})+unit:'未算出';
const funding=(value:string|undefined)=>value==='funded'?'設定条件内':value==='shortfall'?'追加資金が必要':'資金の充足は未確認';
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

export function TurnoverScreen({load,offline,openDetails}:TurnoverScreenProps) {
  const [state,setState]=useState<{owner:typeof load;data:TurnoverReport|null;busy:boolean;error:string}>({owner:load,data:null,busy:!offline,error:''});
  const [detailError,setDetailError]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [tab,setTab]=useState('overview');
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
    <Text accessibilityRole="header" style={s.title}>在庫回転・収益分析</Text>
    <Note>同じ資金・倉庫・人員で、販売を待つ場合と入れ替える場合を比較します。</Note>
    <Button label="分析を再読み込み" disabled={offline||state.busy} onPress={()=>setAttempt(v=>v+1)}/>
    {openDetails&&!offline&&<Button label="グラフ・試算条件を開く" onPress={()=>{setDetailError(false);void openDetails().catch(()=>setDetailError(true));}}/>}
    {detailError&&<Text accessibilityRole="alert" style={s.warning}>詳細画面を開けませんでした。</Text>}
    {state.busy&&<View accessibilityLiveRegion="polite" style={s.loading}><ActivityIndicator color={colors.blue}/><Text style={s.note}>実績と試算条件を読み込んでいます。</Text></View>}
    {offline&&<Text accessibilityRole="alert" style={s.warning}>圏外です。{data?'表示中の分析は前回取得した結果です。通信復旧後に再読み込みします。':'通信できる状態で分析を読み込んでください。'}</Text>}
    {state.error&&<Text accessibilityRole="alert" style={s.warning}>{state.error}{data?' 表示中の分析は前回取得した結果です。':''}</Text>}
    {data&&<>
      <ReportDate report={data}/>
      <View style={s.tabs}>{[['overview','運用比較'],['history','販売実績'],['inventory','現在庫'],['validation','根拠・不足']].map(([key,label])=><Button key={key} label={label} selected={tab===key} onPress={()=>setTab(key)}/>)}</View>
      {tab==='overview'?<Overview report={data}/>:tab==='history'?<History report={data}/>:tab==='inventory'?<Stock report={data}/>:<Validation report={data}/>}
    </>}
  </ScrollView>;
}

function ReportDate({report}:{report:TurnoverReport}) {return <Note>集計基準日：{report.asOf} ／ 取得日時：{report.generatedAt}。将来の金額・数量は試算です。</Note>;}

function Overview({report}:{report:TurnoverReport}) {
  const [choice,setChoice]=useState('category'),sim=report.simulation;
  if(!sim.baseline||!sim.optimized)return <Section title="シミュレーションの算出条件"><Note>{sim.notes.join('\n')||'仕入・販売履歴と、営業に使える資金・倉庫・処理能力を確認してください。'}</Note></Section>;
  const choices=[{key:'category',label:'カテゴリー別の比較参考案',scenario:sim.optimized},{key:'baseline',label:'従来運用',scenario:sim.baseline},...sim.scenarios.map(v=>({key:String(v.threshold),label:`${v.threshold}か月で業者間販売`,scenario:v}))];
  const selected=choices.find(v=>v.key===choice)??choices[0],a=sim.baseline.metrics,b=selected.scenario.metrics;
  const profit=sim.optimizationBasis==='economicProfit'?'economicProfit':sim.optimizationBasis==='economicContribution'?'economicContribution':sim.optimizationBasis==='operatingProfit'?'operatingProfit':'contribution';
  const label=profit==='economicProfit'?'期末価値調整後の期待利益':profit==='economicContribution'?'期末価値調整後の判明費用控除後利益':profit==='operatingProfit'?'営業利益':'判明費用控除後の利益';
  const fields:[string,keyof typeof b][]=[[label,profit],['会計上の営業利益','operatingProfit'],['売上高','revenue'],['判明費用控除後の利益','contribution'],['仕入額','purchases'],['平均在庫原価','averageInventory'],['期末在庫原価','endingInventory'],['期末在庫の回収見込','endingTerminalNet'],['期末売掛金','endingReceivables'],['期末の試算資金残高','endingCash'],['月末時点の最大資金不足額','cashShortfall']];
  return <View style={s.stack}>
    <Section title={`${report.settings.months}か月間の運用比較`}>
      <Note>過去の実績から作った将来の試算です。開始時の資金・在庫・倉庫・スタッフの処理能力と期間をそろえ、方針を比較します。</Note>
      <Choice label="比較する運用" value={choice} choices={choices} onChange={setChoice}/>
      <Text style={s.warning}>{funding(b.funding)}。{b.funding==='shortfall'?'追加の資金手当てを前提とする参考案です。':b.funding==='funded'?'月内の入出金・人員配置や実績の再現性は別途確認が必要です。':'資金の充足を確認してから判断してください。'}</Text>
      <Note>指標ごとに「従来運用 → 選択した運用」を表示します。</Note>
      {fields.map(([name,key])=><View key={name} style={s.card}><Text style={s.label}>{name}</Text><Text selectable style={s.value}>{amount(a[key] as number)} → {amount(b[key] as number)}</Text>{typeof a[key]==='number'&&typeof b[key]==='number'&&<Note>差額 {amount((b[key] as number)-(a[key] as number))}</Note>}</View>)}
      <Values rows={[["在庫回転期間",`${number(a.turnoverMonths,'か月')} → ${number(b.turnoverMonths,'か月')}`]]}/>
      <Note>期末在庫原価は売却して回収できる金額ではありません。期末回収見込と現金の入金も区別してください。未算出は利益ゼロとして扱いません。</Note>
      {b.operatingProfit==null&&<Text style={s.warning}>未確認の費用があるため、営業利益は未算出です。判明費用による暫定比較です。</Text>}
      {!!sim.missingCosts.length&&<Note>未確認の費用：{sim.missingCosts.join('・')}</Note>}
    </Section>
    <Section title="カテゴリー別の比較参考案">{Object.entries(sim.optimized.thresholds).map(([category,months])=><Values key={category} rows={[[category,months==null?'従来運用':`${months}か月で業者間販売`]]}/>)}<Note>実際の最適月数や利益を保証するものではありません。</Note></Section>
    <Section title="計算に使った条件">{sim.notes.map((note,i)=><Note key={i}>{note}</Note>)}</Section>
  </View>;
}

function History({report}:{report:TurnoverReport}) {
  const [category,setCategory]=useState(''),[channel,setChannel]=useState('all'),[page,setPage]=useState(0);
  const history=report.history;
  const choices=[{key:'',label:'全カテゴリー'},...history.groups.map(g=>({key:g.category,label:g.category}))];
  const rows=history.monthlySaleDurations.flatMap(month=>{const group=category?month.categories[category]:month;if(!group)return [];const value=channel==='all'?group:group.channels[channel];return value?[{month:month.month,...value}]:[];}).sort((a,b)=>b.month.localeCompare(a.month));
  const pages=Math.ceil(rows.length/6),position=Math.min(page,Math.max(0,pages-1));
  return <View style={s.stack}><Section title="月別の販売期間（販売終了月で集計）">
    <Note>実績です。登録された販売開始日から販売終了日までの日数を数量で加重します。仕入日からの日数とは別です。開始日欠損・不正日付は日数集計から除きます。</Note>
    <Choice label="カテゴリー" value={category} choices={choices} onChange={v=>{setCategory(v);setPage(0);}}/>
    <Choice label="成約チャネル" value={channel} choices={[{key:'all',label:'すべてのチャネル'},{key:'retail',label:'通常販売'},{key:'wholesale',label:'業者間販売'},{key:'unknown',label:'チャネル不明'}]} onChange={v=>{setChannel(v);setPage(0);}}/>
    {!rows.length&&<Note>この条件で表示できる成約実績はありません。</Note>}
    {rows.slice(position*6,position*6+6).map(row=><View key={row.month} style={s.card}><Text style={s.subheading}>{row.month}</Text><Values rows={[["成約明細数",number(row.recordCount,'件')],["成約数量",number(row.units,'点')],["日数算出数量",number(row.datedUnits,'点')],["平均販売日数",number(row.meanDays,'日')],["販売日数の中央値",number(row.medianDays,'日')],["開始日欠損の数量",number(row.missingStartUnits,'点')],["日付不整合の数量",number(row.invalidDateUnits,'点')]]}/></View>)}
    <Pager page={position} pages={pages} onChange={setPage}/>
    <Note>終了日不明の成約は月別に振り分けられません：{number(history.monthlySaleDurationExclusions.missingEndUnits,'点')}／{number(history.monthlySaleDurationExclusions.missingEndRecords,'件')}。販売前の整備期間と廃棄の退出日は混ぜません。</Note>
  </Section><Section title="カテゴリー実績">{history.groups.filter(g=>!category||g.category===category).map(g=><View key={g.category} style={s.card}><Text style={s.subheading}>{g.category}</Text><Values rows={[["明細数",number(g.recordCount,'件')],["在庫",number(g.stockUnits,'点')],["通常販売済",number(g.retailSoldUnits,'点')],["業者間販売済",number(g.wholesaleSoldUnits,'点')],["販売先不明",number(g.unknownSoldUnits,'点')],["平均仕入原価",amount(g.meanCost)],["平均実売価格",amount(g.meanSalePrice)],["平均粗利益",amount(g.meanGrossProfit)],["実質商品利益計",amount(g.totalNetProfit)]]}/></View>)}</Section></View>;
}

function Stock({report}:{report:TurnoverReport}) {
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[kind,setKind]=useState('all'),[page,setPage]=useState(0),[expanded,setExpanded]=useState<string|null>(null);
  const all=report.simulation.candidates,term=normalize(query);
  const rows=all.filter(row=>(!category||row.category===category)&&(kind==='all'||(kind==='candidate'?row.candidate:row.overdue))&&(!term||[row.id,row.name,row.brand,row.category].some(value=>normalize(value??'').includes(term))));
  const pages=Math.ceil(rows.length/10),position=Math.min(page,Math.max(0,pages-1));
  return <Section title="現在庫のA/B比較">
    <Note>金額は1点あたりです。Aは通常販売で待つ、Bは今業者間で売って入れ替える場合です。同じ1か月後・3か月後で、残った在庫の回収見込も含めて比べます。支払い済みの費用は再計上しません。</Note>
    {report.simulation.stockTotal>all.length&&<Text accessibilityRole="alert" style={s.warning}>現在庫 {report.simulation.stockTotal}件のうち、取得した {all.length}件を表示しています。検索と絞り込みの対象は取得済みの商品だけです。</Text>}
    <TextInput accessibilityLabel="商品名・ブランド・カテゴリー・IDで検索" placeholder="商品名・ブランド・IDで検索" value={query} onChangeText={v=>{setQuery(v);setPage(0);}} autoCorrect={false} style={s.input}/>
    <Choice label="カテゴリー" value={category} choices={[{key:'',label:'全カテゴリー'},...Array.from(new Set(all.map(r=>r.category))).map(v=>({key:v,label:v}))]} onChange={v=>{setCategory(v);setPage(0);}}/>
    <Choice label="候補の絞り込み" value={kind} choices={[{key:'all',label:'すべての現在庫'},{key:'candidate',label:'業者間販売候補'},{key:'overdue',label:'比較案の期間に到達'}]} onChange={v=>{setKind(v);setPage(0);}}/>
    <Note>{rows.length}件</Note>
    {!rows.length&&<Note>この条件に一致する現在庫はありません。</Note>}
    {rows.slice(position*10,position*10+10).map((row,index)=>{const id=`${row.id}-${position*10+index}`;return <View key={id} style={s.card}>
      <Text style={s.subheading}>{row.name}</Text><Note>{row.brand||'ブランド未記録'} ／ {row.category} ／ {row.id}</Note>
      <Values rows={[["数量",number(row.quantity,'点')],["仕入原価",amount(row.cost)],["現在の販売価格",amount(row.currentPrice)],["試算の通常成約単価",amount(row.expectedSalePrice)],["仕入からの保管期間",number(row.ageMonths,'か月')],["販売開始からの期間",number(row.saleAgeMonths,'か月')]]}/>
      <Text style={s.note}>{row.candidate?'業者間販売候補':row.overdue?'比較案の期間に到達':!Number.isFinite(row.delta)||row.comparisons?.find(c=>c.months===1)?.conditional?'条件付き・判断材料不足':'継続候補（試算）'}</Text>
      <Button label={`${expanded===id?'閉じる':'1か月・3か月のA/B比較を見る'}：${row.name}`} onPress={()=>setExpanded(expanded===id?null:id)}/>
      {expanded===id&&<>
        {!row.comparisons?.length&&<Note>同じ期間でのA/B比較は未算出です。</Note>}
        {row.comparisons?.map(c=><View key={c.months} style={s.section}><Text style={s.subheading}>{c.months}か月後の比較</Text><Values rows={[["A：通常販売で待つ",amount(c.holdExpected)],["B：売って入れ替える",amount(c.replacementExpected)],["差（B−A）",amount(c.delta)],["A：期末回収見込",amount(c.holdTerminalNet)],["B：期末回収見込",amount(c.replacementTerminalNet)],["追加で仕入れる数量",number(c.incrementalPurchasedQty,'点')],["資金の確認",funding(c.funding)]]}/>{c.conditional&&<Text style={s.warning}>条件付き・判断材料不足</Text>}{c.assumptions?.map((note,i)=><Note key={i}>{note}</Note>)}</View>)}
        <Note>翌月販売確率の参照標本：{number(row.probabilitySupport?.atRisk,'点')}。商品単体の再現性や差額の信頼区間は未確認です。標本不足・費用欠損・仕入れ不能によって判断は変わります。未算出を利益ゼロとは扱いません。</Note>
      </>}
    </View>;})}
    <Pager page={position} pages={pages} onChange={setPage}/>
  </Section>;
}

const missingLabels:Record<string,string>={purchaseDate:'仕入日',saleStartDate:'販売開始日',saleEndDate:'販売終了日',purchaseCost:'仕入原価',saleDate:'販売日',salePrice:'実売価格',fee:'販売手数料',shipping:'会社負担配送費',maintenance:'整備費',currentPrice:'現在の販売価格',quantity:'数量',brand:'ブランド',channel:'販売チャネル'};
const excludedLabels:Record<string,string>={rugs:'ラグ・カーペット',unclassified:'カテゴリー未分類',unknownStatus:'在庫状況不明',missingQuantity:'数量不明',futurePurchase:'基準日後の仕入れ',invalidDates:'販売日が仕入日より前'};
function Validation({report}:{report:TurnoverReport}) {
  const {history,verification:v}=report;
  const backtest=v?.policyBacktest;
  return <View style={s.stack}>
    <Section title="使用した自社実績"><Values rows={[["取り込んだ明細",number(history.coverage.inputRows,'件')],["分析対象の明細",number(history.coverage.analyzedRows,'件')],["分析対象数量",number(history.coverage.analyzedUnits,'点')],["販売済",number(history.coverage.soldUnits,'点')],["未販売",number(history.coverage.stockUnits,'点')],["販売期間の推定に使えた数量",number(history.coverage.survivalUnits,'点')]]}/></Section>
    <Section title="販売確率の期間外検証">{v?<><Note>{v.cutoff} 時点で未販売の在庫を対象に、{v.end} までの {v.holdoutMonths} か月間を照合しました。</Note><Values rows={[["学習対象",number(v.trainingUnits,'点')],["評価できた数量",number(v.testUnits,'点')],["評価範囲外",number(v.skippedUnits,'点')],["通常販売予測",number(v.predictedRetailUnits,'点')],["通常販売実績",number(v.actualRetailUnits,'点')],["Brierスコア",v.brierScore==null?'未算出':v.brierScore.toFixed(4)]]}/>{v.reason&&<Note>{v.reason}</Note>}<Note>Brierスコアは数量で加重した確率予測の二乗誤差です。0に近いほど誤差が小さくなります。業者間販売へ切り替えた場合の利益増加の実証とは別です。</Note></>:<Note>販売確率を検証できる履歴が不足しています。</Note>}</Section>
    {v?.monetary&&<Section title="検証期間の金額照合">{Object.entries(v.monetary).map(([key,value])=><View style={s.card} key={key}><Text style={s.subheading}>{{retailRevenue:'通常販売売上',grossProfit:'通常販売粗利益',contribution:'販売・整備費控除後（保管費前）'}[key]||key}</Text><Values rows={[["金額照合対象",number(value.units,'点')],["予測額",amount(value.predicted)],["実績額",amount(value.actual)],["差額（予測−実績）",amount(value.error)]]}/></View>)}<Note>金額の根拠が不足する行は、予測と実績からともに除外します。</Note></Section>}
    <Section title="前年に選んだ期限を翌年の記録で検証">{backtest?.test?<><Note>学習期間 {backtest.trainStart}〜{backtest.cutoff} ／ 評価終了 {backtest.end}。選んだ期限：{backtest.threshold==null?'強制販売なし':`${backtest.threshold}か月`}。</Note>
      <Note>「従来運用 → 前年に選んだ期限」の順です。</Note>
      <Values rows={[["営業利益",`${amount(backtest.test.baseline.operatingProfit)} → ${amount(backtest.test.selected.operatingProfit)}`],["判明費用控除後の利益",`${amount(backtest.test.baseline.contribution)} → ${amount(backtest.test.selected.contribution)}`],["期末回収見込",`${amount(backtest.test.baseline.endingRecovery)} → ${amount(backtest.test.selected.endingRecovery)}`],["追加資金の必要額",`${amount(backtest.test.baseline.fundingGap)} → ${amount(backtest.test.selected.fundingGap)}`]]}/>
      <Note>実際に違う方針を実行した結果ではなく、記録上の機会を使った再試算です。再仕入れや未知の成約は仮定の影響を受けます。</Note><Note>{backtest.fixedOverheadNote||backtest.overheadNote}</Note>
    </>:<Note>{backtest?.reason||'独立した翌年の検証に必要な仕入・成約記録が不足しています。'}</Note>}{backtest?.notes?.map((note,i)=><Note key={i}>{note}</Note>)}</Section>
    <Section title="項目の不足・対象外"><Note>欠損数量です。数量不明は1点に換算せず対象外の明細数に含めます。</Note><Values rows={Object.entries(history.missing).map(([key,value])=>[missingLabels[key]||key,number(value,'点')])}/><Text style={s.subheading}>対象外・日付不整合の明細数</Text><Values rows={Object.entries(history.excluded).map(([key,value])=>[excludedLabels[key]||key,number(value,'件')])}/><Note>未確認の費用：{report.simulation.missingCosts.join('・')||'表示項目なし（商品単体の欠損は別途確認）'}。支出額の記録が欠ける商品は実質利益を未算出とします。</Note></Section>
    <Section title="計算方法と推定条件">
      <Note>保管費は仕入日から成約日または基準日までの保有期間で計算します。販売期間・販売確率は販売開始日から測り、開始日欠損を仕入日で補いません。未販売商品は基準日まで観察した在庫として残します。</Note>
      <Note>通常販売・業者間販売・経路不明の販売を別々の退出として推定します。販売先不明の成約も滞留率に反映しますが、通常・業者の内訳には確認できた成約だけを数えます。廃棄日の信頼できる記録がなく、廃棄退出率は実績から推定できません。</Note>
      <Note>12か月超は観察された在庫月数と販売件数から退出率を推定します。価格帯の標本が不足する場合はカテゴリー全体の販売曲線を使います。</Note>
      <Note>粗利益は実売額から仕入原価を引きます。実質商品利益はさらに販売手数料、会社負担配送費、整備費、配賦保管費を控除します。未販売在庫もそれまでの整備費・配賦保管費を計上します。</Note>
      <Note>固定賃料方式は全社費用に倉庫賃料を計上します。商品別の配賦保管費はスペース評価の参考値で、全社費用へ二重に加算しません。会計上の営業利益、期末価値調整後利益、現金は別々に確認してください。</Note>
    </Section>
  </View>;
}

const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.paper},body:{padding:16,paddingBottom:36,gap:12,width:'100%',maxWidth:800,alignSelf:'center'},title:{fontSize:21,fontWeight:'700',color:colors.text},heading:{fontSize:17,fontWeight:'700',color:colors.text},section:{gap:12,padding:14,borderWidth:1,borderColor:colors.border,borderRadius:12,backgroundColor:'white'},note:{fontSize:13,lineHeight:21,color:'#526359'},label:{fontSize:13,lineHeight:20,color:'#526359',flexShrink:1},value:{fontSize:14,lineHeight:22,color:colors.text,fontWeight:'600',textAlign:'right',flexShrink:1,fontVariant:['tabular-nums']},valueRow:{flexDirection:'row',justifyContent:'space-between',gap:12,paddingVertical:8,borderBottomWidth:1,borderColor:colors.border},button:{minHeight:44,paddingHorizontal:12,paddingVertical:11,borderWidth:1,borderColor:colors.border,borderRadius:8,justifyContent:'center',alignItems:'center',marginVertical:3},buttonText:{fontSize:14,lineHeight:20,color:'#264e47',textAlign:'center'},selected:{backgroundColor:'#264e47',borderColor:'#264e47'},selectedText:{color:'white',fontWeight:'700'},disabled:{opacity:.4},tabs:{flexDirection:'row',flexWrap:'wrap',gap:8},shade:{flex:1,backgroundColor:'#0005',justifyContent:'flex-end'},sheet:{maxHeight:'80%',padding:20,paddingBottom:30,gap:12,borderTopLeftRadius:20,borderTopRightRadius:20,backgroundColor:'white'},pager:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},warning:{fontSize:14,lineHeight:22,color:'#8b3c16',padding:12,backgroundColor:'#fff3df',borderRadius:8},loading:{flexDirection:'row',alignItems:'center',gap:10},input:{minHeight:48,borderWidth:1,borderColor:colors.border,borderRadius:8,padding:12,fontSize:16,color:colors.text},card:{padding:12,borderRadius:8,backgroundColor:colors.surface,gap:8},subheading:{fontSize:15,fontWeight:'700',lineHeight:23,color:colors.text},stack:{gap:12},
});

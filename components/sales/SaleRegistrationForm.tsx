'use client';
import React,{useEffect,useRef,useState} from 'react';
import {SOLD_OUT_MARKETS,UNLISTED_SALE_MARKETS,japanToday,validateSoldOut,type SoldOutRequest,type SoldOutResult} from '../../lib/inventory/soldOutInput';
import {allocateFee,calculateFee,type SaleCandidate,type FeeConfig} from '../../lib/saleCandidates/model';
import {saleAmounts,saleTitle,type SalePricing} from '../../lib/inventory/salePricing';
import {stockCountTitle} from '../../lib/inventory/stockCountTitle';
import {yahooPaymentPlan,paymentDate} from '../../lib/saleCandidates/yahooPaymentModel';
import {SaleFormStyles} from './SaleFormStyles';
export type SaleProduct={id:string;name:string;quantity:number;updatedAt:string;market?:string|null;salePrice?:number|null;externalProductId?:string|null};
type Outcome={ok:true;result:SoldOutResult}|{ok:false;code?:string;error:string};
export function SaleRegistrationForm({item,candidate,fees,save,onComplete,onCancel,onLocked}:{item:SaleProduct;candidate?:SaleCandidate;fees?:FeeConfig;save:(r:SoldOutRequest)=>Promise<Outcome>;onComplete:(r:SoldOutResult)=>void;onCancel:()=>void;onLocked?:(value:boolean)=>void}){
 const yahooPayment=yahooPaymentPlan(candidate),waitingForPayment=!!yahooPayment?.waiting;
 const [quantity,setQuantity]=useState(candidate?(candidate.quantity===null?'':String(candidate.quantity)):'1');
 const [name,setName]=useState(candidate?.name||item.name),[date,setDate]=useState(candidate?.saleDate||japanToday()),[externalId,setExternalId]=useState(candidate?.orderId??item.externalProductId??'');
 const [market,setMarket]=useState(candidate?({BASE:'ベイス',MERCARI:'メルカリSHOP',YAHOO:'ヤフオク',DIRECT:'直接取引'}[candidate.channel]):item.market||'');
 // Direct entry has no purchase notification amount: start from the selected
 // inventory price. An unreadable marketplace amount must still stay blank.
 const initialPrice=candidate?.source==='DIRECT'?(candidate.unitPrice??item.salePrice):candidate?candidate.unitPrice:item.salePrice;
 const [withoutListing,setWithoutListing]=useState(false);
 const allowWithoutListing=!candidate||candidate.channel==='DIRECT';
 const changeWithoutListing=(value:boolean)=>{setWithoutListing(value);setError('');if(value&&!(UNLISTED_SALE_MARKETS as readonly string[]).includes(market))setMarket('直接取引');};
 const [price,setPrice]=useState(initialPrice==null?'':String(initialPrice));
 const [shipping,setShipping]=useState(candidate?.shipping==null?'':String(candidate.shipping));
 const [setMode,setSetMode]=useState(false),[perSet,setPerSet]=useState('2'),[checked,setChecked]=useState(false);
 const total=Number(price)*Number(quantity),physicalQuantity=Number(quantity)*(setMode?Number(perSet):1);
 const soldTitle=saleTitle(stockCountTitle(name,physicalQuantity),{mode:setMode?'SET':'UNIT',units:Number(quantity),itemsPerUnit:setMode?Number(perSet):1,unitPrice:null,unitCommission:null});
 const [commission,setCommission]=useState(''),[feeManual,setFeeManual]=useState(false),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[route,setRoute]=useState(candidate?.orderRoute??'UNKNOWN');
 const inflight=useRef(false),pending=useRef<SoldOutRequest|null>(null),reviewPanel=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(review)reviewPanel.current?.scrollIntoView({block:'start'});},[review]);
 const channel=market==='ベイス'?'BASE':market==='メルカリSHOP'?'MERCARI':market==='ヤフオク'?'YAHOO':'DIRECT';
 // Multi-line BASE fees must be allocated once for the order, never once per line.
 const feeAvailable=channel!=='YAHOO'&&!(channel==='BASE'&&candidate&&candidate.orderLineCount>1&&!candidate?.feeAllocation);
 const orderFee=Number.isSafeInteger(total)&&total>=0&&feeAvailable&&(channel!=='BASE'||route!=='UNKNOWN')?calculateFee(channel,channel==='BASE'?(candidate?.orderTotal??total):Number(price),candidate?.payment||'',fees,route==='PAY_ID_APP'):null;
 const lineFee=candidate?.confirmedLineFee??(orderFee!==null&&candidate?.feeAllocation?allocateFee(orderFee,candidate?.feeAllocation.amounts)[candidate?.feeAllocation.index]:orderFee);
 const feeUnits=candidate?.quantity&&candidate.quantity>0?candidate.quantity:Number(quantity);
 const autoFee=channel==='YAHOO'?(orderFee!==null&&Number(quantity)>0?orderFee/Number(quantity):null):channel==='BASE'?(lineFee!==null&&feeUnits>0?lineFee/feeUnits:null):orderFee;
 const fee=waitingForPayment?'':feeManual?commission:autoFee===null?'':String(autoFee);
 // Round only the input display. Keep the allocated precision for totals/save.
 const feeDisplay=waitingForPayment?'':feeManual?commission:autoFee===null?'':String(Math.round(autoFee*100)/100);
 const validPhysicalQuantity=Number.isSafeInteger(physicalQuantity)&&physicalQuantity>0;
 const remainingStock=validPhysicalQuantity?item.quantity-physicalQuantity:null;
 const maxUnits=Math.max(1,Math.floor(item.quantity/(setMode?Number(perSet)||1:1)));
 const locked=busy||uncertain;
 useEffect(()=>{onLocked?.(locked);},[locked,onLocked]);
 const pricing:SalePricing={mode:setMode?'SET':'UNIT',units:Number(quantity),itemsPerUnit:setMode?Number(perSet):1,unitPrice:price.trim()?Number(price):null,unitCommission:fee.trim()?Number(fee):null};
 const request=():SoldOutRequest=>({...saleAmounts(pricing),pricing,mutationId:pending.current?.mutationId||crypto.randomUUID(),inventoryId:item.id,expectedUpdatedAt:item.updatedAt,name:stockCountTitle(name,physicalQuantity),saleEndDate:yahooPayment?(waitingForPayment?'':paymentDate(yahooPayment.paidAt!)):date,...(waitingForPayment?{awaitingYahooPayment:true}:{}),externalProductId:externalId,market,...(withoutListing?{withoutEconveniListing:true}:{}),...(channel==='YAHOO'?{saleShippingReceived:shipping.trim()?Number(shipping):null}:{}),...(candidate?{sourceCandidateId:candidate.id}:{})});
 const confirm=()=>{try{const r=request();validateSoldOut(r,item.quantity,item.market??'');if(candidate&&(r.salePrice===null||!fee.trim()&&channel!=='YAHOO'))throw Error('価格と販売手数料を確認してください。');setError('');setChecked(false);setReview(true);}catch(e){setError((e as Error).message);}};
 const submit=async()=>{if(inflight.current||!checked&&!uncertain)return;const r=pending.current||request();pending.current=r;inflight.current=true;setBusy(true);setError('');
  try{const result=await save(r);if(result.ok){onComplete(result.result);return;}setError(result.error);setUncertain(result.code==='UNCONFIRMED');if(result.code!=='UNCONFIRMED'){pending.current=null;setReview(false);}}
  catch{setError('登録結果を確認できません。同じ内容で結果を再確認してください。');setUncertain(true);}
  finally{inflight.current=false;setBusy(false);}
 };
 return <section className="sale-form"><SaleFormStyles/>
 <div className="summary"><strong>{item.name}</strong><p className="hint">在庫ID：{item.id}</p><dl className="stock-flow" aria-label="売却前後の在庫"><div><dt>現在の在庫</dt><dd>{item.quantity}<small>点</small></dd></div><div><dt>今回の売却</dt><dd>{validPhysicalQuantity?physicalQuantity:'—'}{validPhysicalQuantity&&<small>点</small>}</dd></div><div><dt>{waitingForPayment?'入金後に残る在庫':'残る在庫'}</dt><dd>{remainingStock===null?'—':remainingStock<0?<small role="status">数量超過</small>:<>{remainingStock}<small>点</small></>}</dd></div></dl>{setMode&&<p>{perSet}点 × {quantity}セット</p>}{physicalQuantity>0&&physicalQuantity<item.quantity&&stockCountTitle(item.name,item.quantity-physicalQuantity)!==item.name&&<p>{waitingForPayment?'入金後のタイトル：':'残る商品のタイトル：'}{stockCountTitle(item.name,item.quantity-physicalQuantity)}</p>}</div>
 {review?<div ref={reviewPanel} className="review-panel"><h2>売却の内容確認</h2><p>{soldTitle}</p><dl><dt>販売終了日</dt><dd>{yahooPayment?(waitingForPayment?'入金確認後に自動入力':new Date(yahooPayment.paidAt!).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})):date}</dd><dt>ID</dt><dd>{externalId||'未設定'}</dd><dt>市場</dt><dd>{market||'未設定'}</dd><dt>eコンビニへの出品</dt><dd>{withoutListing?'出品なし（紐付けせずに売却登録）':'通常の売却登録'}</dd><dt>販売価格<br/>売却分の合計</dt><dd className="review-total">{price?total.toLocaleString()+'円':'未設定'}</dd><dt>販売手数料<br/>売却分の合計</dt><dd>{fee?Math.round(Number(fee)*Number(quantity)).toLocaleString()+'円':'未設定'}</dd>{channel==='YAHOO'&&<><dt>受取送料<br/>今回の取引分</dt><dd>{shipping.trim()?Number(shipping).toLocaleString()+'円':'未入力'}</dd><dt>決済金額<br/>商品代金＋送料</dt><dd>{price&&shipping.trim()?(total+Number(shipping)).toLocaleString()+'円':'送料確認後に表示'}</dd><dt>受取額（送料込み）<br/>手数料差引後</dt><dd>{price&&shipping.trim()&&fee?(total+Number(shipping)-Math.round(Number(fee)*Number(quantity))).toLocaleString()+'円':'未確定'}</dd></>}</dl><p className="review-notice">{waitingForPayment?'入金待ちとして記録します。在庫数量・商品名は今のまま保持し、入金確認後に売却分の数量・販売終了日時を更新します。他ECの出品停止は、この後に確認して実行できます。':'売却分の「販売中」を外して「売り切れ」に変更します。'}</p><label className="sale-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/><span>選んだ商品・在庫ID・売却点数に間違いありません</span></label></div>:<fieldset disabled={locked} style={{border:0,padding:0}}>
 <label className="sale-check"><input type="checkbox" aria-label="セット売りモード" checked={setMode} onChange={e=>setSetMode(e.target.checked)}/><span>セット売りモード</span></label>{setMode&&<label>1セットの点数<input aria-label="1セットの点数" type="number" inputMode="numeric" min="2" max={item.quantity} value={perSet} onChange={e=>setPerSet(e.target.value)}/></label>}<label>{setMode?'販売セット数':'売却数量'}<div className="quantity"><button type="button" aria-label="売却数量を1減らす" onClick={()=>setQuantity(String(Math.max(1,Number(quantity)-1)))}>−</button><input aria-label="売却数量" type="number" inputMode="numeric" min="1" max={maxUnits} value={quantity} onChange={e=>setQuantity(e.target.value)}/><button type="button" aria-label="売却数量を1増やす" onClick={()=>setQuantity(String(Math.min(maxUnits,Number(quantity)+1)))}>＋</button></div></label>
 <label>商品名<textarea aria-label="商品名" value={name} maxLength={2000} rows={2} onChange={e=>setName(e.target.value)}/></label>
 <label>販売終了日{yahooPayment?<div className="summary" role="status">{waitingForPayment?<>未入金 — 入金確認後に自動入力<span className="hint" style={{display:"block"}}>在庫数量・商品名は今のままです。入金確認後に数量を更新します。出品停止の確認には進めます。</span></>:new Date(yahooPayment.paidAt!).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+'（支払い完了メール）'}</div>:<input aria-label="販売終了日" type="date" value={date} onChange={e=>setDate(e.target.value)}/>}</label>
 <label>{market==='直接取引'?'取引ID（任意）':candidate?.identifierType==='AUCTION'?'オークションID':'注文ID / ID'}<input aria-label="ID" readOnly={!!yahooPayment} value={externalId} maxLength={256} onChange={e=>setExternalId(e.target.value)}/></label>
 {allowWithoutListing&&<><label className="sale-check"><input type="checkbox" checked={withoutListing} onChange={e=>changeWithoutListing(e.target.checked)}/><span>eコンビニに出品しない</span></label><p className="hint">eコンビニに一度も出品していない商品を、身内への販売や直接取引で売却登録します。市場が未設定・ネット販売の場合は「直接取引」に切り替えます。</p></>}
 <label>市場<select aria-label="市場" disabled={!!candidate&&candidate.channel!=='DIRECT'} value={market} onChange={e=>setMarket(e.target.value)}>{(withoutListing?UNLISTED_SALE_MARKETS:[...new Set(['',...SOLD_OUT_MARKETS,...(item.market?[item.market]:[])])]).map(m=><option key={m} value={m}>{m||'未設定'}</option>)}</select></label>
 <label>{setMode?'販売単価（1セット・税込）':'販売単価（1点・税込）'}<input aria-label="販売価格" type="number" inputMode="numeric" min="0" step="1" value={price} onChange={e=>setPrice(e.target.value)}/></label>
 {channel==='YAHOO'&&<label>受取送料（今回の取引分）<input aria-label="受取送料" type="number" inputMode="numeric" min="0" step="1" placeholder="未確認の場合は空欄" value={shipping} onChange={e=>setShipping(e.target.value)}/><span className="hint">購入者から受け取る送料です。数量・セット数にかかわらず、この取引分の合計を入力します。手数料の対象には含めません。</span></label>}
 {<><p>商品代金（単価×数量）：{price&&quantity?total.toLocaleString()+'円':'—'}</p><p className="hint">注文合計：{candidate?.orderTotal?.toLocaleString()??'不明'}円 / 送料：{candidate?.shipping?.toLocaleString()??'不明'}円<br/>送料は商品の販売価格に含めません。{channel==='YAHOO'?'ヤフオクの販売手数料は自動計算しません。未入金時は空欄で記録し、入金後に取引明細の実額を入力してください。':'手数料は設定から計算し、注文の割引や決済方法に合わせて変更できます。'}</p>{channel==="BASE"&&<label>注文経路<select aria-label="注文経路" value={route} onChange={e=>setRoute(e.target.value as typeof route)} disabled={!!candidate?.orderRoute&&candidate.orderRoute!=='UNKNOWN'}><option value="UNKNOWN">未判別・確認してください</option><option value="WEB">Webショップ</option><option value="PAY_ID_APP">PAY IDアプリ</option></select></label>}<label>{setMode?'販売手数料（1セット）':'販売手数料（1点）'}<input aria-label="販売手数料" disabled={waitingForPayment} placeholder={channel==='YAHOO'?'実額が未確認の場合は空欄':undefined} type="number" inputMode="decimal" step="any" min="0" value={feeDisplay} onChange={e=>{setFeeManual(true);setCommission(e.target.value);}}/></label>{!feeManual&&autoFee!==null&&!Number.isInteger(autoFee)&&<p className="hint">自動計算の端数は、売却分の合計で調整します。</p>}{candidate?.feeAllocation&&<p className="hint">注文全体の手数料を商品代金の比率で配分しています。合計は注文1件分の手数料と一致します。</p>}{channel==='BASE'&&!feeAvailable&&<p className="hint">この注文は複数商品を含みます。注文全体の手数料を配分し、この商品の手数料を入力してください。</p>}{candidate?.warnings.map((w,i)=><p className="hint" key={i}>{w}</p>)}</>}
 </fieldset>}
 {error&&<p role="alert" className="error">{error}</p>}<div className="actions"><button onClick={review&&!uncertain?()=>setReview(false):onCancel} disabled={locked}>{review&&!uncertain?'戻る':'キャンセル'}</button><button className="primary" disabled={busy||review&&!checked&&!uncertain} onClick={review||uncertain?submit:confirm}>{busy?'登録を確認中…':uncertain?'登録結果を再確認':review?'売却を確定':'内容確認'}</button></div>
 </section>;
}

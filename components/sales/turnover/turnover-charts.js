const inks=['#275c49','#aa5435','#476a98','#66567c'];
export const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1});
export const fmt=(v,unit='',digits=0)=>Number.isFinite(v)?new Intl.NumberFormat('ja-JP',{maximumFractionDigits:digits}).format(v)+unit:'未算出';
export const yen=v=>fmt(v,'円'), pct=v=>Number.isFinite(v)?fmt(100*v,'%',1):'未算出', months=v=>fmt(v,'か月',1);
export function table(headers,rows,{highlight=-1,classes=[]}={}){
 return '<div class="scroll"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map((r,i)=>'<tr'+(i===highlight?' class="best"':'')+'>'+r.map((v,j)=>'<td'+(classes[j]?' class="'+esc(classes[j])+'"':'')+'>'+esc(v??'未算出')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export function chart(title,labels,series,{unit='',highlight=-1,highlightLabel='最大',xvalues=null,xunit='',xlabel='横軸',bars=false}={}){
 const w=520,h=244,left=65,right=25,top=25,bot=47,plotW=w-left-right,plotH=h-top-bot;
 const vals=series.flatMap(s=>s.values.filter((v,i)=>Number.isFinite(v) && (!xvalues || Number.isFinite(xvalues[i]))));
 if(!vals.length)return '<figure><figcaption>'+esc(title)+'</figcaption><p>計算に必要な実績または設定が不足しています。</p></figure>';
 const low=Math.min(0,...vals),peak=Math.max(0,...vals),high=peak===low?low+1:peak,span=high-low;
 const y=v=>top+(high-v)/span*plotH;
 const xs=(xvalues||labels.map((_,i)=>i)).filter(Number.isFinite),min=Math.min(...xs),max=Math.max(...xs);
 const x=i=>{const v=xvalues?xvalues[i]:i;return (bars?left+plotW*(i+.5)/labels.length:left+plotW*(max===min?.5:(v-min)/(max-min||1)));};
 let art='';
 for(let i=0;i<4;i++){const val=high-i*span/3,yy=y(val);art+='<path stroke="#dce3dc" d="M'+left+' '+yy+'h'+plotW+'"/><text x="'+(left-6)+'" y="'+(yy+4)+'" text-anchor="end">'+esc(n.format(val))+'</text>';}
 let previousX=-Infinity;
 (xvalues?labels.map((_,i)=>i).sort((a,b)=>x(a)-x(b)):labels.map((_,i)=>i)).forEach(i=>{
   if(xvalues&&!Number.isFinite(xvalues[i]))return;
   const xx=x(i),label=xvalues?n.format(xvalues[i])+xunit:labels[i];
   if(xx-previousX<(bars?48:40)&&labels.length>3)return;
   previousX=xx;art+='<text x="'+xx+'" y="'+(h-21)+'" text-anchor="middle">'+esc(String(label).length>7?String(label).slice(0,6)+'…':label)+'</text>';
 });
 series.forEach((s,k)=>{
   let path='',pen=false;
   s.values.forEach((v,i)=>{
     if(!Number.isFinite(v)||(xvalues&&!Number.isFinite(xvalues[i]))){pen=false;return;}
     const xx=x(i),yy=y(v);
     path+=(pen?'L':'M')+xx+' '+yy;pen=true;
   });
   const ink=inks[k%inks.length];if(!bars&&!xvalues)art+='<path stroke="'+ink+'" stroke-width="2.6" fill="none" d="'+path+'"/>';
   s.values.forEach((v,i)=>{
     if(!Number.isFinite(v)||(xvalues&&!Number.isFinite(xvalues[i])))return;
     const cluster=Math.min(plotW/labels.length*.62,56),bw=cluster/(bars?series.length:1);
     const px=x(i)+(bars?(k-(series.length-1)/2)*bw:0),py=y(v),selected=i===highlight&&k===0,color=selected?'#b2471e':ink;
     const horizontal=xvalues?'・'+xlabel+' '+n.format(xvalues[i])+xunit:'';
     const tooltip='<title>'+esc(labels[i]+horizontal+'・'+s.name+' '+n.format(v)+unit+(selected?'（'+highlightLabel+'）':''))+'</title>';
     if(bars)art+='<rect x="'+(px-bw/2)+'" y="'+Math.min(py,y(0))+'" width="'+bw+'" height="'+Math.max(1,Math.abs(py-y(0)))+'" fill="'+color+'">'+tooltip+'</rect>';
     else art+='<circle cx="'+px+'" cy="'+py+'" r="'+(selected?5.8:3.1)+'" fill="'+color+'">'+tooltip+'</circle>';
     if(selected)art+='<circle cx="'+px+'" cy="'+py+'" r="8.3" stroke="#a84d2e" fill="none"/>';
   });
 });
 const legend=series.map((s,k)=>'<span><i class="dot" style="background:'+inks[k%inks.length]+'"></i>'+esc(s.name)+'</span>').join('');
 const xHeaders=xvalues?[xlabel]:[];
 const valueRows=labels.map((v,i)=>[v,...(xvalues?[fmt(xvalues[i],xunit,2)]:[]),...series.map(s=>fmt(s.values[i],unit,2))]);
 return '<figure><figcaption>'+esc(title)+'</figcaption><p class="legend">'+legend+(xvalues?'　横軸 '+esc(xlabel)+'（'+esc(xunit)+'）':'')+(unit?'　単位 '+esc(unit):'')+'</p><svg role="img" aria-label="'+esc(title)+'" viewBox="0 0 '+w+' '+h+'" xmlns="http://www.w3.org/2000/svg" font-size="12" fill="#46544d">'+art+'</svg><details><summary>数値を見る</summary>'+table(['区分',...xHeaders,...series.map(s=>s.name)],valueRows,{highlight})+'</details></figure>';
}

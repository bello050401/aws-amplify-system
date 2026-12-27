export function Studio(){
 return <svg className="studio-wall" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
   <rect width="100" height="100" fill="#f2f1df"/>
   <rect y="47" width="100" height="53" fill="#f5e1c3"/>
   <rect y="46" width="100" height="2" fill="#ddbe98"/>
 </svg>
}
export function Friend({i,variant=0}:{i:number;variant?:number}){
 const coat=variant?['#996249','#aa7545','#b493ab'][i]:['#c57546','#765c50','#e7ad66'][i],shirt=variant?['#5976aa','#419281','#bb6259'][i]:['#3a8f84','#df8052','#6888af'][i];
 return <svg viewBox="0 0 170 164" role="img" aria-label={['リス','くま','うさぎ'][i]}>
 <ellipse cx="85" cy="149" rx="77" ry="12" fill="#573e28" opacity=".2"/>
 <rect x="42" y="68" width="86" height="70" rx="20" fill="#8a5034"/>
 <rect x="51" y="79" width="68" height="50" rx="20" fill={shirt}/>
 <g className="friend-head">{[-1,1].map(s=><g key={s} transform={'translate('+(85+s*30)+' 36) rotate('+s*18+')'}><ellipse rx={i===2?12:17} ry={i===2?34:18} fill={coat}/><ellipse rx="9" ry={i===2?25:10} fill="#f5b19a"/></g>)}
 <ellipse cx="85" cy="57" rx="46" ry="39" fill={coat}/><ellipse cx="85" cy="72" rx="35" ry="22" fill="#fff1ce"/>
 {[63,107].map(x=><g key={x}><ellipse cx={x} cy="56" rx="5" ry="7" fill="#352d29"/><circle cx={x+1} cy="53" r="1.8" fill="white"/><ellipse cx={x} cy="70" rx="7" ry="4" fill="#f1987b"/></g>)}
 <ellipse cx="85" cy="66" rx="6" ry="4" fill="#4a302a"/><path d="M77 74Q85 82 93 74" stroke="#593d2d" fill="none" strokeWidth="2.5" strokeLinecap="round"/>
 {i===1&&<g stroke="#343638" strokeWidth="3" fill="none"><circle cx="63" cy="56" r="14"/><circle cx="107" cy="56" r="14"/><path d="M77 55H93"/></g>}
 {i===0&&<path fill={variant?"#536c9d":"#497c62"} d="M49 34Q77-9 120 26L131 32Q92 27 49 34"/>}
 {i===2&&<path fill={variant?"#5f588e":"#dc6348"} d="M107 23Q81-1 88 30L106 26Q134 44 126 13Z"/>}</g>
 <path stroke="#884329" strokeWidth="10" d="M27 116V151M143 116V151"/>
 <rect x="9" y="108" width="152" height="23" rx="7" fill="#995236"/><rect x="7" y="103" width="156" height="17" rx="7" fill="#ffbc73"/>
 <rect x="39" y="103" width="80" height="14" rx="4" fill="#47605c"/>
 {[0,1].map(row=>Array.from({length:10},(_,n)=><rect key={row+'-'+n} x={43+n*7.3} y={105+row*6} width="5.7" height="4" rx="1" fill="#f7efd9"/>))}
 <circle className="paw-left" cx="55" cy="101" r="10" fill={coat}/><circle className="paw-right" cx="101" cy="101" r="10" fill={coat}/>
 <g transform="translate(114 75) skewY(-8)">
 <path d="M22 25V39M12 39H32" fill="none" stroke="#435354" strokeWidth="5" strokeLinecap="round"/>
 <rect width="48" height="34" rx="5" fill="#435354"/>
 <rect x="3" y="3" width="42" height="26" rx="3" fill="#c3dad4"/>
 <g className="screen-code" fill={shirt}>
 <rect x="8" y="9" width="23" height="3" rx="1"/><rect x="8" y="15" width="32" height="3" rx="1"/><rect x="8" y="21" width="16" height="3" rx="1"/>
 <rect className="caret" x="27" y="20" width="2" height="5"/></g></g>
 <g className="smalltalk" opacity="0"><path d="M133 57Q124 57 124 47Q124 36 135 36H154Q165 36 165 47Q165 57 154 57H142L132 64Z" fill="#fffef6"/>
 {[135,144,153].map(x=><circle key={x} cx={x} cy="47" r="2.4" fill="#689481"/>)}</g>
 </svg>
}

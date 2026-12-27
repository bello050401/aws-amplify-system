export function Studio(){
 return <svg className="studio-wall" aria-hidden="true" viewBox="0 0 840 400" preserveAspectRatio="xMidYMid slice">
 <defs>
 <linearGradient id="day" x2="0" y2="1"><stop stopColor="#79ced1"/><stop offset="1" stopColor="#fff8cb"/></linearGradient>
 <pattern id="oak" width="180" height="60" patternUnits="userSpaceOnUse"><rect width="180" height="60" fill="#ffdc9e"/><path fill="#f7cb8b" d="M0 0H180V30H0Z"/><path stroke="#c68450" opacity=".5" fill="none" d="M0 0H180M0 30H180M60 0V30M150 30V60M5 15Q45 22 55 16M117 41q20 6 26 2"/></pattern>
 <pattern id="leaf" width="48" height="44" patternUnits="userSpaceOnUse"><rect width="48" height="44" fill="#ffeaba"/><path fill="#edcb85" d="M24 30Q5 26 10 12Q25 13 24 30M25 30Q25 14 38 16Q40 28 25 30"/></pattern>
 <g id="fern"><ellipse cy="18" rx="32" ry="9" fill="#78482e" opacity=".16"/><path fill="#bb694e" d="M-19-18H19L14 17Q0 24-14 17Z"/><path stroke="#ffe8bf" strokeWidth="4" d="M-18-9H18M-15 3H15"/>{[-65,-34,0,35,63].map((a,i)=><path key={a} transform={'translate(0 -16) rotate('+a+')'} fill={['#458661','#67a04b','#368665','#86b84e','#3e9468'][i]} d="M0 0Q-28-36 0-60Q25-40 0 0"/>)}</g>
 </defs>
 <rect width="840" height="200" fill="url(#leaf)"/><rect y="185" width="840" height="215" fill="url(#oak)"/><path stroke="#ae693f" strokeWidth="15" d="M0 182H840"/>
 <rect x="201" y="-14" width="438" height="166" rx="28" fill="url(#day)" stroke="#a76440" strokeWidth="16"/>
 <circle cx="531" cy="42" r="27" fill="#fff4ad"/><path fill="#fffdfa" d="M290 61q0-17 19-14q10-30 42-7q20-3 24 21Z"/>
 <path d="M207 111Q262 44 403 112Q551 39 633 95V143H207Z" fill="#94c777"/>
 {Array.from({length:12},(_,i)=><path key={i} transform={'translate('+(225+i*35)+' 145) scale(1 '+(.55+i%4*.15)+')'} fill={['#478c65','#6ca850','#307955'][i%3]} d="M-17 0L-6-22H-15L0-58L16-22H8L18 0Z"/>)}
 <path d="M351 0V149M489 0V149M205 79H635" stroke="#efac68" strokeWidth="9"/><rect x="178" y="142" width="484" height="15" rx="7" fill="#ad6542"/>
 {[95,745].map(x=><g key={x} transform={'translate('+x+' 0)'}><rect x="-63" y="64" width="126" height="126" rx="9" fill="#ad613a"/>{[75,128].map(y=><g key={y}><rect x="-54" y={y} width="108" height="42" fill="#764430"/>{Array.from({length:7},(_,i)=><rect key={i} x={-51+14*i} y={y+6+(i%3)*4} width="12" height={36-i%3*4} rx="2" fill={['#f0aa45','#8fbb8c','#f9d2a4','#de7655','#66a697'][i%5]}/>)}</g>)}<use href="#fern" transform="translate(0 49) scale(.7)"/></g>)}
 <ellipse cx="420" cy="301" rx="327" ry="85" fill="#5ca594" stroke="#fff2ca" strokeWidth="7"/><ellipse cx="420" cy="301" rx="312" ry="73" fill="none" stroke="#bbe0ac" strokeWidth="4" strokeDasharray="9 6"/>
 <use href="#fern" x="49" y="253"/><use href="#fern" x="789" y="247"/>
 </svg>
}
export function Friend({i}:{i:number}){
 const coat=['#c57546','#765c50','#e7ad66'][i],shirt=['#3a8f84','#df8052','#6888af'][i];
 return <svg viewBox="0 0 170 164" role="img" aria-label={['リス','くま','うさぎ'][i]}>
 <ellipse cx="85" cy="149" rx="77" ry="12" fill="#573e28" opacity=".2"/>
 <rect x="42" y="68" width="86" height="70" rx="20" fill="#8a5034"/>
 <rect x="51" y="79" width="68" height="50" rx="20" fill={shirt}/>
 <g className="friend-head">{[-1,1].map(s=><g key={s} transform={'translate('+(85+s*30)+' 36) rotate('+s*18+')'}><ellipse rx={i===2?12:17} ry={i===2?34:18} fill={coat}/><ellipse rx="9" ry={i===2?25:10} fill="#f5b19a"/></g>)}
 <ellipse cx="85" cy="57" rx="46" ry="39" fill={coat}/><ellipse cx="85" cy="72" rx="35" ry="22" fill="#fff1ce"/>
 {[63,107].map(x=><g key={x}><ellipse cx={x} cy="56" rx="5" ry="7" fill="#352d29"/><circle cx={x+1} cy="53" r="1.8" fill="white"/><ellipse cx={x} cy="70" rx="7" ry="4" fill="#f1987b"/></g>)}
 <ellipse cx="85" cy="66" rx="6" ry="4" fill="#4a302a"/><path d="M77 74Q85 82 93 74" stroke="#593d2d" fill="none" strokeWidth="2.5" strokeLinecap="round"/>
 {i===1&&<g stroke="#343638" strokeWidth="3" fill="none"><circle cx="63" cy="56" r="14"/><circle cx="107" cy="56" r="14"/><path d="M77 55H93"/></g>}
 {i===0&&<path fill="#497c62" d="M49 34Q77-9 120 26L131 32Q92 27 49 34"/>}
 {i===2&&<path fill="#dc6348" d="M107 23Q81-1 88 30L106 26Q134 44 126 13Z"/>}</g>
 <path stroke="#884329" strokeWidth="10" d="M27 116V151M143 116V151"/>
 <rect x="9" y="108" width="152" height="23" rx="7" fill="#995236"/><rect x="7" y="103" width="156" height="17" rx="7" fill="#ffbc73"/>
 <circle cx="49" cy="102" r="10" fill={coat}/><circle cx="122" cy="102" r="10" fill={coat}/>
 {i===2?<g><rect x="59" y="89" width="51" height="27" rx="6" fill="#334c48"/><circle cx="85" cy="101" r="12" fill="#82b6b4" stroke="#f4e9c2" strokeWidth="4"/></g>:<g><rect x="56" y="85" width="58" height="32" rx="5" fill={i?'#fff2ce':'#385452'}/>{i?[0,1,2].map(n=><rect key={n} x={68+n*12} y={103-n*6} width="8" height={8+n*6} fill={shirt}/>):<path d="M79 96L72 101L79 106M91 96L98 101L91 106" stroke="white" fill="none" strokeWidth="2"/>}</g>}
 </svg>
}

import { memo } from 'react'

/** Resolution-independent portico, using one local coordinate system for the facade. */
const row = (count:number)=>Array.from({length:count},(_,n)=>n)
// Keep decorative geometry identical between the server renderer and the browser.
// Trigonometric calculations can differ in the last floating-point digits across JS engines,
// which is enough for React to report an SVG attribute hydration mismatch.
const stable = (value:number) => Math.round(value * 1000) / 1000
const leaf = 'M0 0 C-4 -2 -5 -7 -3 -12 C1 -8 2 -5 0 0'
const acanthus = 'M0 0Q9 -4 10 -10Q5 -10 0 0M4 -5Q2 -12 5 -15Q9 -12 4 -5M10 -11Q13 -19 19 -18Q18 -13 10 -11'
export const Court = memo(function Court() {
  return <svg className="court" aria-hidden="true" viewBox="0 0 820 220" preserveAspectRatio="xMaxYMid meet" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="horizon" x1="0" x2="0.98" y1="0" y2=".18">
        <stop stopColor="#eff5fc" stopOpacity="0"/><stop offset=".55" stopColor="#deebfa"/><stop offset="1" stopColor="#cbddf3"/>
      </linearGradient>
      <linearGradient id="pillar" x2="1" y2=".1">
        <stop stopColor="#f8fbff"/><stop offset=".33" stopColor="#e9f2ff"/><stop offset=".64" stopColor="#c0d5ec"/><stop offset=".9" stopColor="#91b0d4"/><stop offset="1" stopColor="#b8cde7"/>
      </linearGradient>
      <linearGradient id="wall" x2="0" y2="1">
        <stop stopColor="#7999be"/><stop offset=".68" stopColor="#a4bfde"/><stop offset="1" stopColor="#c7dbef"/>
      </linearGradient>
      <linearGradient id="distant" x2="0" y2="1">
        <stop stopColor="#aec8e4"/><stop offset="1" stopColor="#e3eefb"/>
      </linearGradient>
      <linearGradient id="skyFade">
        <stop stopColor="white" stopOpacity="0"/><stop offset=".38" stopColor="white"/>
      </linearGradient>
      <mask id="mist"><rect width="820" height="220" fill="url(#skyFade)"/></mask>
      <pattern id="hatch" width="3" height="3" patternUnits="userSpaceOnUse">
        <path d="M-1 1L1 -1 M0 3L3 0 M2 4L4 2" stroke="#476c96" strokeWidth=".34"/>
      </pattern>
      <pattern id="tile" width="18" height="12" patternUnits="userSpaceOnUse">
        <path d="M0 6 H18 M0 0 H18 M5 0 V6 M14 6 V12" stroke="#517aa7" strokeWidth=".5" opacity=".4"/>
      </pattern>
      <pattern id="dentil" width="6" height="5" patternUnits="userSpaceOnUse">
        <path fill="#6b8db3" d="M0 0H6V5H0Z"/><path fill="#dfeafa" d="M0 0H4V4H0Z"/>
      </pattern>
      <g id="stone-column" stroke="#6387ae" strokeWidth=".65" strokeLinejoin="round">
        <path d="M-12 10H12L15 155H-15Z" fill="url(#pillar)"/>
        {[-10.6,-8.5,-5.9,-2.8,.5,3.8,7,9.6,11].map((x,i)=><path key={x} d={`M${x-1} 16Q${x} 12 ${x+0.9} 16L${x*1.22+1} 146H${x*1.22-1}Z`} strokeWidth=".46" strokeOpacity=".75" fill={i>4?'#6a92ba':'#8faccd'} fillOpacity={i>4?'.32':'.18'}/>)}
        <path d="M-12 14H12L12.4 33 -12 19Z" fill="url(#hatch)" stroke="none"/>
        <path d="M-17 1H17L15 4H-15Z M-15 5H15L12 12H-12Z" fill="url(#pillar)"/>
        <path d="M-13 12H13V14H-13Z M-20 -2H20V1H-20Z" fill="#eff6fd"/>
        {row(7).map(i=><path key={i} d={leaf} transform={`translate(${i*3.3-9.5} 11) scale(.39 .5)`} fill="#eef6ff"/>)}
        <path d="M-14 4Q-7 2 0 5Q7 2 14 4" strokeWidth="1.2"/>
        {[-1,1].map(n=><g key={n} transform={`scale(${n} 1)`}>
          <path d="M8 5C17 0 20 4 18 9S8 13 9 7Z" fill="#dce9fa"/>
          <path d="M10 9C9 5 17 3 17 8C17 12 11 12 11 8C11 6 15 5 15 8C15 9 13 10 13 8"/>
        </g>)}
      </g>
      <g id="orchard">
        <path d="M-4 14L-2 -15 -11 -25M0 13L1 -10 14 -24M0 -4V-36" stroke="currentColor" strokeWidth="2"/>
        {row(36).map(i=><circle key={i} cx={stable(Math.sin(i*6.67)*(11+i%11))} cy={stable(-30+Math.cos(i*.6)*14+Math.sin(i*5)*4)} r={4+i%7} fill="currentColor" opacity={.45+i%3*.2}/>)}
      </g>
      <g id="bird"><path d="M0 0 Q5 -1 9 3 Q11 -2 17 -3 Q11 -1 9.5 5 Q6 1 0 0Z" fill="#537ca6"/></g>
    </defs>
    <rect width="820" height="220" fill="url(#horizon)"/>
    <g mask="url(#mist)">
      <circle cx="323" cy="104" r="53" fill="#fff8e6" opacity=".72"/>
      <path fill="#fff" opacity=".46" d="M29 95Q84 99 107 83T177 76Q183 60 218 67Q250 47 272 72Q295 72 307 83L361 90Z M528 77Q572 70 597 70Q621 43 655 51Q675 14 715 43Q758 35 774 56L820 64V79Z"/>
      <path d="M8 150L130 125 171 136Q229 114 251 118L305 127 358 108 470 126 588 101 784 119 820 110V220H0Z" fill="#c3d8ed" opacity=".56"/>
      <g fill="url(#distant)" opacity=".8">
        {row(48).map(i=><g key={i} transform={`translate(${i*18+14} ${169-((i*87)%37)})`}>
          <rect width={12+i%14} height="90"/><rect x="3" y={-i%7} width="7" height="10"/>
          {row(6).map(j=><path key={j} d={`M2 ${j*5+2}h10`} stroke="white" strokeDasharray="1 2" strokeOpacity=".6"/>)}
        </g>)}
        <path d="M210 204V107L223 95V204M224 204V96L232 106V204M249 204L253 78 259 65H264L271 204M277 204V109L296 102V204M312 202V124H330V202M360 201V101L381 85V201"/>
        <path d="M259 78V192M255 91L267 87M254 103L268 99M254 116L268 112M253 129L269 125M252 142L270 138M281 112V181M285 111V181M289 110V182M293 109V182" stroke="white" strokeWidth="1.5" opacity=".68"/>
      </g>
      <path d="M0 189L147 167 258 188 343 170 454 175V220H0Z" fill="#c6d9ed"/>
      {row(17).map(i=><use key={i} href="#orchard" color={['#a8c3df','#bfd1e7','#95b4d5'][i%3]} transform={`translate(${110+i*20} ${214+(i%4)*5}) scale(${.39+(i%5)*.1})`}/>)}
      <g fill="#c8dcee" stroke="#83a4c9" strokeWidth=".65">
        <path d="M249 220V163L477 117V220Z"/>
        <path d="M244 163L477 112V118L248 168Z M250 172L477 122V127L251 177Z" fill="#edf4fd"/>
        {row(12).map(i=><path key={i} d={`M${257+i*15} ${179-i*3.2}l9 -2v56h-9Z`} fill="#98b7da"/>)}
      </g>
      <g stroke="#668bb5" strokeWidth=".9" strokeLinejoin="round">
        <path d="M577 24L877 102V232H571Z" fill="url(#wall)"/>
        <path d="M697 60L831 91V240H697Z" fill="url(#tile)"/>
        {row(5).map(i=><g key={i} transform={`translate(${713+i*29} ${124+i*4}) scale(.8 1) skewY(10)`}>
          <rect x="-9" width="19" height="105" fill="#6d90b8"/>
          <path d="M-7 0V105M0 0V105M-9 17H9M-9 48H9M-9 79H9" stroke="#c8ddf4"/>
          <use href="#stone-column" x="16" y="-13" opacity=".76" />
        </g>)}
        <path d="M706 56L869 99V109L699 69Z M705 90L844 122V128L702 98Z" fill="#bdd1ea"/>
        <path d="M709 69L835 100M706 75L835 106M705 87L835 119M705 93L835 125" strokeWidth="1.7"/>
      </g>
      <g transform="translate(371 95) skewY(-6)" stroke="#6387ae" strokeLinejoin="round" strokeWidth=".85">
        <path d="M2 9H331V192H2Z" fill="url(#wall)"/>
        <path d="M2 10H331V193H2Z" fill="url(#tile)"/>
        {row(6).map(i=><g key={i} transform={`translate(${39+i*50} 60)`}>
          <rect x="-9" y="4" width="19" height="104" fill="#577da8"/>
          <path d="M-7 7V111M1 6V111M-9 23H9M-9 47H9M-9 69H9" stroke="#acc6e2" strokeWidth=".85"/>
          <path d="M-16 0H16L12 4H-12Z" fill="#c4d8eb"/>
        </g>)}
        <path d="M2 26H330V78L2 51Z" fill="url(#hatch)" stroke="none"/>
        {row(7).map(i=><use key={i} href="#stone-column" x={15+i*50.8} y="39"/>)}
        <path d="M-5 3H340V19H-5Z M-1 20H336V32H-1Z" fill="#dfebfa"/>
        <path d="M-6 6H341V11H-6Z" fill="url(#dentil)"/>
        <path d="M-2 16H338M-4 13H338M0 24H335M1 30H335" stroke="#87a4c8"/>
        <path d="M-5 16H340L337 20H-3Z M-4 31H339L335 36H0Z" fill="#f6faff"/>
        {row(17).map(i=><path key={i} d={`M${5+i*20} 21v9h6v-9M${8+i*20} 21v9`} stroke="#88a6c8"/>)}
        <path d="M-10 0L166 -57L345 0V5H-10Z" fill="#f5faff"/>
        <path d="M0 -2L166 -55L334 -2Z" fill="url(#dentil)"/>
        <path d="M8 -2L166 -50L324 -2Z" fill="#dbeafa"/>
        <path d="M25 -5L166 -45L307 -5Z" fill="#a8c3df"/>
        <path d="M26 -6L166 -45L307 -6Z" fill="url(#hatch)" stroke="none"/>
        <path d="M-13 -1L166 -60L347 -1L346 2L166 -56L-12 2Z" fill="#f7fbff"/>
        {[-1,1].map(n=><g key={n} transform={`translate(166 -9) scale(${n} 1)`} strokeWidth=".72" fill="#e7f1fc">
          <path d="M15 -6C30 8 59 -24 82 -5S124 -2 124 -2Q101 -5 85 -12Q61 -24 38 -10Q26 -5 15 -10Z"/>
          {row(5).map(i=><path key={i} d={acanthus} transform={`translate(${20+i*16} ${1-i*.08}) scale(${1-i*.12} ${1.42-i*.2})`}/>)}
        </g>)}
        <circle cx="166" cy="-23" r="15" fill="#daeafa"/>
        <circle cx="166" cy="-23" r="12.5"/>
        <path strokeWidth="1.2" d="M166 -33V-14M162 -15H170M157 -28L166 -29L175 -28M159 -27L155 -21H163L159 -27M173 -27L169 -21H177L173 -27M155 -21Q159 -16 163 -21M169 -21Q173 -16 177 -21"/>
      </g>
      <g opacity=".92">
        {row(8).map(i=><use key={i} href="#orchard" color={['#95b4d3','#799cbe','#b5cbe0'][i%3]} transform={`translate(${758+i*15} ${246-i%4*4}) scale(${.65+i*.22})`}/>)}
        {row(4).map(i=><use key={i} href="#orchard" color={['#8caccf','#acc6e1','#93b1d4','#a1bddd'][i]} transform={`translate(${276+i*24} ${224+(i%2)*7}) scale(${.85+i%3*.3})`}/>)}
      </g>
      <use href="#bird" transform="translate(281 52) scale(.74) rotate(-10)"/><use href="#bird" transform="translate(305 42) scale(1.08) rotate(8)"/><use href="#bird" transform="translate(335 54) scale(.59)"/>
    </g>
  </svg>
})


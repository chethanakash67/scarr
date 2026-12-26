const paths={
  pin:'M9 3h6l-1 6 4 4v2H6v-2l4-4-1-6Z M12 15v7',
  saved:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4V4Z',
  lock:'M7 10V7a5 5 0 1 1 10 0v3 M5 10h14v11H5z M12 14v3',
  search:'M17 17l5 5 M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0',
  location:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  date:'M4 5h16v16H4z M8 3v5m8-5v5M4 11h16',
  cake:'M4 11h16v10H4z M8 11V7m4 4V6m4 5V7M8 3v1m4-2v1m4 0v1M4 15q2 4 4 0 2 4 4 0 2 4 4 0 2 4 4 0',
  work:'M3 7h18v13H3z M8 7V4h8v3 M3 11l9 3 9-3M12 12v4',
  education:'M2 9l10-5 10 5-10 5L2 9z M6 11v6q6 5 12 0v-6 M22 9v7',
  languages:'M2 5h12M8 2v3m4 0Q10 14 3 17M5 8q2 5 7 7m0 6 5-13 5 13m-8-4h6',
  stats:'M3 3v18h18 M7 17v-6m6 6V6m6 11V9',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  page:'M6 3h12v18H6z M9 8h6M9 12h6M9 16h3',
  chat:'M3 4h18v13H9l-6 4z M7 9h10M7 13h5',
  trend:'M2 18l7-7 4 4 8-10m-7 0h7v7',
  camera:'M3 7h5l2-3h4l2 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
}
export function Glyph({name,fill=false,size=16}:{name:keyof typeof paths,fill?:boolean,size?:number}){
  return <svg className="glyph" width={size} height={size} viewBox="0 0 24 24" fill={fill?'currentColor':'none'}
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}

/** The landscape, back to front: path, colour and opacity. The profile snapshot draws it too. */
export const hills=[
  ['M0 93Q95 45 190 88T360 99Q426 73 518 111T675 125Q760 98 848 124T1010 92Q1100 39 1200 64V240H0Z','light',.72],
  ['M0 75C135 100 212 200 422 123S655 185 813 142S1020 67 1200 112V240H0Z','shade',.40],
  ['M0 93C178 88 295 220 505 158S708 118 842 156S1024 116 1200 80V240H0Z','shade',.52],
  ['M0 132Q135 102 273 168T610 188Q715 158 859 175T1050 151Q1125 115 1200 120V240H0Z','shade',.82],
  ['M0 220Q108 140 285 201T590 219Q733 178 845 199T1071 194L1200 158V240H0Z','#281910',.25]
] as const
export function Cover({theme,url,children}:{theme:string,url:string|null,children?:React.ReactNode}){
  return <div className={'cover panorama '+theme} style={url?{backgroundImage:'url('+url+')'}:{}}>
    {!url && <svg aria-hidden="true" viewBox="0 0 1200 240" preserveAspectRatio="xMidYMid slice">
      <circle cx="780" cy="110" r="74" fill="#ffefbf" opacity=".22"/>
      <circle cx="780" cy="110" r="58" fill="#fff3cf"/>
      {hills.map(([d,tone,opacity])=><path key={d} d={d} fill={tone[0]==='#'?tone:'var(--'+tone+')'} opacity={opacity}/>)}
      <g stroke="var(--shade)" strokeWidth="2.3" strokeLinecap="round" fill="none">
        <path d="M608 56q10-1 17 6 3-9 14-12M657 35q8-1 12 4 3-7 10-8M642 78q7-2 12 3 2-6 9-7"/>
      </g>
      <g fill="none" stroke="#fff5de" opacity=".23">
        {Array.from({length:9},(_,i)=><path key={i} transform={'translate(0 '+(i*6)+')'} d="M-20 155C135 97 322 250 566 168S886 243 1220 114"/>)}
      </g>
    </svg>}
    {children}
  </div>
}

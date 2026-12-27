import type { ReactNode } from 'react'
import type { Look } from '../state/ui'

const v = (name: string) => `var(--${name})`
const Aa = ({ x, y, size = 22, fill = 'w-text', ...rest }: { x: number; y: number; size?: number; fill?: string } & Record<string, unknown>) => (
  <text x={x} y={y} fontSize={size} fill={v(fill)} style={{ fontFamily: v('display'), fontWeight: v('display-weight') }} {...rest}>Aa</text>
)
const Lines = ({ x, y, w }: { x: number; y: number; w: number }) => <path d={`M${x} ${y}h${w}M${x} ${y + 8}h${w * 0.7}`} stroke={v('w-muted')} strokeWidth="2.5" opacity="0.55" />

/** The simple themes differ in colour and type only, so one drawing does for all of them. */
const PLAIN = (
  <>
    <rect x="22" y="20" width="150" height="90" rx="8" fill={v('w-bg')} stroke={v('w-edge')} strokeOpacity="0.35" />
    <Aa x={38} y={52} size={26} /><Lines x={38} y={66} w={62} />
    <rect x="116" y="33" width="30" height="13" rx="6.5" fill={v('w-solid')} />
    <circle cx="42" cy="88" r="4" fill={v('w-accent')} /><path d="M52 88h54" stroke={v('w-muted')} strokeWidth="2.5" opacity="0.55" />
  </>
)

/** One corner of each world, drawn small in its own colours and type. */
const ART: Partial<Record<Look, ReactNode>> = {
  obsidian: (
    <>
      <path d="M-10 38C30 4 52 60 92 26s48-6 90-34v-20H-10Z" fill={v('c3')} />
      <path d="M-10 30C30-4 58 50 96 20S140 14 175-12M-10 46C34 14 54 68 100 32s50-8 80-36" fill="none" stroke={v('c1')} strokeWidth="3" opacity="0.8" />
      <path d="M-10 38C30 4 52 60 92 26s48-6 90-34" fill="none" stroke={v('c2')} strokeWidth="2.5" />
      <rect x="38" y="42" width="140" height="80" rx="12" fill={v('w-bg')} stroke={v('f-accent')} strokeOpacity="0.6" />
      <Aa x={52} y={70} size={25} /><Lines x={52} y={82} w={52} /><rect x="120" y="54" width="28" height="13" rx="6.5" fill={v('w-solid')} />
    </>
  ),
  ink: (
    <>
      <circle cx="104" cy="26" r="13" fill={v('c2')} />
      <path d="M-5 62C14 58 24 34 38 32s22 20 34 14 20-20 34-12 18 16 34 20v20H-5Z" fill={v('c3')} opacity="0.5" />
      <path d="M-5 74c20 2 34-24 50-20s22 12 40 8 24-4 45 8v12H-5Z" fill={v('c1')} opacity="0.72" />
      <path d="M20 22q4-5 8 0q4-5 8 0" fill="none" stroke={v('c1')} strokeWidth="1.4" />
      <path d="M-5 72h136v40H-5Z" fill={v('w-bg')} /><path d="M-5 72h136" stroke={v('w-edge')} />
      <Aa x={10} y={92} size={20} /><Lines x={44} y={82} w={50} />
      <path d="M131-5h40v110h-40Z" fill={v('f-surface')} /><path d="M131-5v110" stroke={v('w-edge')} />
      <rect x="139" y="9" width="13" height="13" rx="3" fill={v('w-solid')} /><path d="M139 36h14M139 46h11M139 56h14" stroke={v('f-muted')} strokeWidth="2" />
    </>
  ),
  toon: (
    <>
      <path d="M112 34 60-40h36ZM112 34 124-40h40ZM112 34 190-6v34ZM112 34-20-10v28ZM112 34 10 120h-40ZM112 34 190 60v50Z" fill={v('c3')} />
      <g stroke={v('rim')} strokeWidth="3" strokeLinejoin="round">
        <circle cx="116" cy="32" r="20" fill={v('c2')} />
        <path d="M22 34a9 9 0 0 1 4-17 13 13 0 0 1 24-3 10 10 0 0 1 8 20Z" fill={v('c1')} />
        <path d="M-5 78q42-28 84-8t86-6v50H-5Z" fill={v('c4')} />
        <rect x="16" y="50" width="86" height="60" rx="12" fill={v('w-bg')} />
        <rect x="112" y="70" width="34" height="17" rx="8" fill={v('w-solid')} />
      </g>
      <g fill={v('rim')}><circle cx="109" cy="29" r="3.2" /><circle cx="123" cy="29" r="3.2" /></g>
      <path d="M108 37q8 8 16 0" fill="none" stroke={v('rim')} strokeWidth="2.6" strokeLinecap="round" />
      <Aa x={27} y={76} size={24} /><path d="M66 66h24M66 75h16" stroke={v('w-text')} strokeWidth="3.5" strokeLinecap="round" opacity="0.5" />
    </>
  ),
  clay: (
    <>
      <defs>
        <radialGradient id="clay-shine" cx="0.32" cy="0.25" r="0.9"><stop offset="0" stopColor="#fff" stopOpacity="0.75" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.28" /></radialGradient>
        <filter id="clay-drop" x="-30%" y="-30%" width="170%" height="180%"><feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#4a1030" floodOpacity="0.35" /></filter>
      </defs>
      <g filter="url(#clay-drop)">
        {([[122, 24, 21, 'c1'], [148, 58, 15, 'c4'], [84, 14, 13, 'c2'], [18, 18, 17, 'c3']] as const).map(([cx, cy, r, c]) => <g key={c}><circle cx={cx} cy={cy} r={r} fill={v(c)} /><circle cx={cx} cy={cy} r={r} fill="url(#clay-shine)" /></g>)}
        <rect x="14" y="42" width="112" height="78" rx="22" fill={v('w-bg')} /><rect x="14" y="42" width="112" height="78" rx="22" fill="url(#clay-shine)" opacity="0.35" />
        <rect x="84" y="56" width="32" height="17" rx="8.5" fill={v('w-solid')} />
      </g>
      <Aa x={28} y={73} size={25} /><Lines x={29} y={84} w={54} />
    </>
  ),
  arcade: (
    <g shapeRendering="crispEdges">
      <path d="M12 12h4v4h-4zM52 24h4v4h-4zM84 8h4v4h-4zM28 36h4v4h-4zM148 12h4v4h-4z" fill={v('c2')} />
      <path d="M116 12h16v4h4v4h4v16h-4v4h-4v4h-16v-4h-4v-4h-4V20h4v-4h4z" fill={v('c2')} />
      <path d="M0 60h8v-8h12v-8h8v-8h12v8h8v8h12v8h16v-8h12v-8h16v8h12v8h20v-4h24v60H0Z" fill={v('c3')} />
      <path d="M0 68h20v-4h16v-4h12v4h16v4h28v-4h20v-4h16v4h32v44H0Z" fill={v('c4')} opacity="0.7" />
      <path d="M62 40h4v4h4v4h12v-4h4v-4h4v4h-4v4h4v4h4v4h4v12h-4v-8h-4v8h-4v4h-8v-4h8v-4H70v4h8v4h-8v-4h-4v-8h-4v8h-4V56h4v-4h4v-4h4v-4h-4z" fill={v('c1')} stroke={v('rim')} strokeWidth="0" />
      <path d="M12 76h136v32H12z" fill={v('w-bg')} /><path d="M12 72h136v4H12zM8 76h4v40H8zM148 76h4v40h-4z" fill={v('rim')} />
      <Aa x={22} y={95} size={21} /><path d="M104 82h32v10h-32z" fill={v('w-solid')} />
    </g>
  ),
  sketch: (
    <>
      <g fill="none" stroke={v('c1')} strokeWidth="1.8" strokeLinecap="round">
        <circle cx="128" cy="26" r="13" /><path d="M113 32c-8 5-10 9-7 10 5 2 20-3 32-11s17-14 13-16c-3-1-7 0-12 2" /><path d="M122 33l8-10M127 36l9-11" opacity="0.7" />
        <path d="M80 14v9M75.500 18.500h9M96 34v6M93 37h6" />
      </g>
      <rect x="20" y="22" width="78" height="100" rx="3" fill={v('w-bg')} stroke={v('w-edge')} strokeWidth="1.6" transform="rotate(-3 60 70)" />
      <g transform="rotate(-3 60 70)"><path d="M20 60h78M20 70h78M20 80h78M20 90h78M20 100h78" stroke={v('rule')} strokeWidth="1.4" /><path d="M34 22v100" stroke={v('margin')} strokeWidth="1.6" /><path d="M40 50h32" stroke={v('marker')} strokeWidth="11" /><Aa x={41} y={55} size={29} />{[34, 46, 58, 70, 82, 94].map((y) => <circle key={y} cx="27" cy={y} r="2" fill={v('f-bg')} />)}</g>
      <path d="M104 74l34-20 6 9-34 20-9 1z" fill={v('w-solid')} opacity="0.92" /><path d="M48 76l7 7 16-19" fill="none" stroke={v('c2')} strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  desktop: (
    <g shapeRendering="crispEdges">
      <rect width="160" height="100" fill={v('c3')} />
      <g fill={v('c1')} opacity="0.9"><path d="M10 10h16v12H10zM10 36h16v12H10zM10 62h16v12H10z" /></g><path d="M12 25h12M12 51h12M12 77h12" stroke="#fff" strokeWidth="2" />
      {([[38, 12, 86, 62], [58, 32, 92, 60]] as const).map(([x, y, w, h], i) => (
        <g key={x}><rect x={x} y={y} width={w} height={h} fill={v('w-surface')} /><path d={`M${x} ${y + h}V${y}h${w}`} fill="none" stroke={v('hi')} strokeWidth="2" /><path d={`M${x} ${y + h}h${w}V${y}`} fill="none" stroke={v('ink')} strokeWidth="2" /><rect x={x + 3} y={y + 3} width={w - 6} height="10" fill={i ? v('w-solid') : v('lo')} /><rect x={x + w - 12} y={y + 4.500} width="7" height="7" fill={v('w-surface')} /></g>
      ))}
      <rect x="62" y="49" width="84" height="38" fill={v('w-bg')} /><Aa x={68} y={69} size={18} /><Lines x={68} y={76} w={56} />
    </g>
  ),
  neon: (
    <>
      <defs><linearGradient id="neon-sun" x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--c2)" /><stop offset="1" stopColor="var(--c1)" /></linearGradient><linearGradient id="neon-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--f-bg)" /><stop offset="1" stopColor="var(--c4)" /></linearGradient></defs>
      <rect width="160" height="62" fill="url(#neon-sky)" /><circle cx="80" cy="46" r="34" fill="url(#neon-sun)" />
      <path d="M40 38h80v2H40zM40 45h80v3H40zM40 53h80v4H40z" fill={v('c4')} />
      <rect y="62" width="160" height="40" fill={v('f-bg')} />
      <path d="M0 62h160M0 67h160M0 75h160M0 88h160M80 62v40M68 62 40 102M92 62l28 40M54 62-4 102M106 62l58 40M36 62l-60 30M124 62l60 30" stroke={v('c3')} strokeWidth="1.2" fill="none" />
      <rect x="14" y="18" width="50" height="30" rx="4" fill={v('w-bg')} stroke={v('c3')} /><Aa x={21} y={40} size={18} fill="w-accent" />
      <rect x="104" y="74" width="40" height="14" rx="4" fill={v('w-solid')} />
    </>
  ),
}

export const LookArt = ({ look }: { look: Look }) => <svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden>{ART[look] ?? PLAIN}</svg>

import { ClipboardPaste, Copy, Dices, PanelBottom, PanelLeft, PanelRight, RotateCcw, Trash2 } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { isHex, withLight } from '../lib/color'
import { copy } from '../lib/copy'
import { toast, toastError, useStore } from '../state/feedback'
import { FONTS, TITLE_FONTS, nudged, styleStore, type Style } from '../state/style'
import { LOOKS, keepOutfits, lookStore, outfitCode, outfitNow, outfitStore, readOutfit, resetStyle, setStyle, themeStore, wearOutfit, type Outfit } from '../state/ui'
import { Button, IconButton } from './Button'
import { ColourField } from './ColourField'
import { Field, Segments, Tabs } from './Field'
import { Brightness, LookPicker } from './LookPicker'
import { reveal } from './reveal'

type Part = 'theme' | 'colour' | 'type' | 'layout' | 'saved'

/** Pairs that go well together, for people who don’t want to pick four colours. `undefined` leaves it to the theme. */
const PALETTES: { name: string; paper: string; accent: string; frame?: string }[] = [
  { name: 'Midnight', paper: '#10131f', accent: '#8fb0ff' }, { name: 'Matcha', paper: '#eef2e4', accent: '#4f7a3a' }, { name: 'Peach', paper: '#fff1e6', accent: '#d9552b' }, { name: 'Grape', paper: '#1a1026', accent: '#c79bff' },
  { name: 'Ocean', paper: '#e8f3f6', accent: '#0f6f86', frame: '#0b3441' }, { name: 'Cocoa', paper: '#1d1512', accent: '#f0b27a' }, { name: 'Bubblegum', paper: '#fff0f6', accent: '#d6247c' }, { name: 'Lemon', paper: '#fffbe0', accent: '#5b4bd6', frame: '#ffd83d' },
  { name: 'Forest', paper: '#0e1a14', accent: '#7fdca4' }, { name: 'Ember', paper: '#1b0f0e', accent: '#ff7a59' },
]
const LABELS = { accent: ['Accent', 'Buttons, links and highlights'], paper: ['Page', 'What you write on, and the panels'], ink: ['Text', 'Words, everywhere'], frame: ['Background', 'Behind the page, and the bar'] } as const
const TOKENS = { accent: '--w-solid', paper: '--w-bg', ink: '--w-text', frame: '--f-bg' } as const

/** Everything about how Orbyt looks, changed while you watch. */
export function Studio({ start = 'theme' }: { start?: Part }) {
  const [part, setPart] = useState<Part>(start)
  return (
    <div className="studio">
      <Tabs<Part> label="What to change" value={part} onChange={setPart} tabs={[{ value: 'theme', label: 'Theme' }, { value: 'colour', label: 'Colour' }, { value: 'type', label: 'Type' }, { value: 'layout', label: 'Layout' }, { value: 'saved', label: 'Saved' }]} />
      <div className="studio-part" role="tabpanel" aria-label={part} key={part}>
        {part === 'theme' ? <LookPicker /> : part === 'colour' ? <Colours /> : part === 'type' ? <Type /> : part === 'layout' ? <Layout /> : <Saved />}
      </div>
    </div>
  )
}

const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="studio-row"><h3>{title}</h3>{children}</section>

function Colours() {
  const style = useStore(styleStore)
  useStore(themeStore)
  useStore(lookStore)
  const root = getComputedStyle(document.documentElement)
  const own = Object.keys(LABELS).some((k) => style[k as keyof typeof LABELS])
  return (
    <>
      <Brightness />
      <Row title="Ready-made">
        <ul className="palettes">
          {PALETTES.map(({ name, ...colours }) => {
            const on = style.paper === colours.paper && style.accent === colours.accent
            return <li key={name}><button type="button" aria-pressed={on} onClick={(e) => { const from = e.currentTarget; reveal(() => setStyle({ frame: undefined, ink: undefined, ...colours }), from) }}><span className="duo" style={{ background: `linear-gradient(135deg, ${colours.frame ?? colours.paper} 50%, ${colours.paper} 50%)` }}><i style={{ background: colours.accent }} /></span>{name}</button></li>
          })}
        </ul>
      </Row>
      <Row title="Your own">
        {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((key) => {
          const used = root.getPropertyValue(TOKENS[key]).trim()
          const shown = isHex(used) ? used : '#888888'
          return (
            <ColourField
              key={key} label={LABELS[key][0]} value={style[key]} shown={style[key] ?? shown} onChange={(hex) => setStyle({ [key]: hex })} onClear={() => setStyle({ [key]: undefined })}
              note={key !== 'accent' && nudged(style[key], used) ? 'Shifted a little, so it stays readable' : LABELS[key][1]}
            />
          )
        })}
        <p className="muted">Pick anything. Orbyt works out the shades between, and keeps text readable on them, by day and by night.</p>
      </Row>
      {own && <div className="row"><Button icon={<RotateCcw aria-hidden />} onClick={() => setStyle({ accent: undefined, paper: undefined, ink: undefined, frame: undefined })}>Back to the theme’s colours</Button></div>}
    </>
  )
}

function Fonts<K extends string>({ title, fonts, value, onChange, sample }: { title: string; fonts: Record<K, { name: string; css: string }>; value: K | undefined; onChange: (font: K | undefined) => void; sample: string }) {
  const options: [K | undefined, { name: string; css: string }][] = [[undefined, { name: 'Theme’s', css: 'inherit' }], ...(Object.entries(fonts) as [K, { name: string; css: string }][])]
  return (
    <Row title={title}>
      <ul className="fonts">
        {options.map(([id, font]) => <li key={id ?? ''}><button type="button" aria-pressed={value === id} onClick={() => onChange(id)}><span style={{ fontFamily: font.css }} aria-hidden>{sample}</span>{font.name}</button></li>)}
      </ul>
    </Row>
  )
}

function Type() {
  const style = useStore(styleStore)
  return (
    <>
      <Fonts title="Titles" sample="Orbit" fonts={TITLE_FONTS} value={style.title} onChange={(title) => setStyle({ title })} />
      <Fonts title="Text" sample="Aa" fonts={FONTS} value={style.font} onChange={(font) => setStyle({ font })} />
      <Choice title="Size of everything" value={String(style.size ?? 100)} options={[['90', 'Small'], ['100', 'Normal'], ['110', 'Large'], ['120', 'Larger'], ['135', 'Largest']]} onChange={(v) => setStyle({ size: v === '100' ? undefined : Number(v) })} />
    </>
  )
}

const Choice = ({ title, value, options, onChange }: { title: string; value: string; options: [string, ReactNode][]; onChange: (value: string) => void }) => (
  <Row title={title}><Segments label={title} wide value={value} options={options.map(([v, label]) => ({ value: v, label }))} onChange={onChange} /></Row>
)

function Layout() {
  const style = useStore(styleStore)
  /** The middle choice is the theme’s own, and is not kept. */
  const set = <K extends keyof Style>(key: K, plain: string) => (v: string) => setStyle({ [key]: v === plain ? undefined : v })
  return (
    <>
      <Choice title="The bar" value={style.bar ?? 'dock'} onChange={set('bar', 'dock')} options={[['left', <><PanelLeft aria-hidden />Left</>], ['dock', <><PanelBottom aria-hidden />Orbit</>], ['right', <><PanelRight aria-hidden />Right</>]]} />
      <Row title="Corners">
        <div className="corners" role="group" aria-label="Corners">
          {([[undefined, 'Theme’s', '30%'], ['sharp', 'Sharp', '0'], ['soft', 'Soft', '18%'], ['round', 'Round', '38%'], ['bubble', 'Bubble', '70%']] as const).map(([id, name, r]) => (
            <button key={name} type="button" aria-pressed={style.corners === id} onClick={() => setStyle({ corners: id })}><i style={{ '--corner': r } as CSSProperties} className={id ? '' : 'is-plain'} aria-hidden />{name}</button>
          ))}
        </div>
      </Row>
      <Choice title="Room between things" value={style.space ?? 'normal'} onChange={set('space', 'normal')} options={[['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']]} />
      <Choice title="Width of pages" value={style.width ?? 'normal'} onChange={set('width', 'normal')} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} />
      <Choice title="Scene behind it all" value={style.scene ?? 'soft'} onChange={set('scene', 'soft')} options={[['soft', 'Gentle'], ['full', 'Full'], ['off', 'Off']]} />
      <Choice title="Movement" value={style.motion ?? 'full'} onChange={set('motion', 'full')} options={[['full', 'Springy'], ['calm', 'Calm'], ['none', 'None']]} />
    </>
  )
}

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
/** A look nobody has seen before. The colours still go through the same care for contrast. */
function surprise(): Outfit {
  const hue = `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`
  const other = `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`
  const dark = Math.random() < 0.55
  return {
    name: 'Surprise', look: pick(LOOKS).id, theme: dark ? 'dark' : 'light',
    style: {
      accent: withLight(hue, dark ? 0.8 : 0.5), paper: withLight(other, dark ? 0.2 : 0.95), title: pick(Object.keys(TITLE_FONTS)) as Style['title'], corners: pick(['sharp', 'soft', 'round', 'bubble'] as const),
      ...(Math.random() < 0.4 ? { frame: withLight(hue, dark ? 0.3 : 0.86) } : {}),
    },
  }
}

function Saved() {
  const outfits = useStore(outfitStore)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const save = () => {
    keepOutfits([outfitNow(name.trim() || `My look ${outfits.length + 1}`), ...outfits])
    setName('')
  }
  const paste = () => {
    const found = readOutfit(code)
    if (!found) return toastError('That isn’t a theme code. It starts with orbyt1:')
    reveal(() => wearOutfit(found), document.activeElement)
    keepOutfits([found, ...outfits])
    setCode('')
    toast(`Wearing “${found.name}”`)
  }
  return (
    <>
      <Row title="Keep what you have now">
        <form className="studio-line" onSubmit={(e) => { e.preventDefault(); save() }}><Field label="Name for this look"><input value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} /></Field><Button type="submit" variant="primary" disabled={outfits.length >= 24}>Save look</Button></form>
      </Row>
      {outfits.length > 0 && (
        <Row title="Your looks">
          <ul className="outfits">
            {outfits.map((o, i) => (
              <li key={`${i}${o.name}`}>
                <button type="button" onClick={(e) => { const from = e.currentTarget; reveal(() => wearOutfit(o), from) }}><span className="duo" data-look={o.look} data-theme={o.theme === 'light' ? 'light' : 'dark'} style={{ background: o.style.paper ?? 'var(--w-bg)' }}><i style={{ background: o.style.accent ?? 'var(--w-solid)' }} /></span><span><strong>{o.name}</strong><small>{LOOKS.find((l) => l.id === o.look)?.name}</small></span></button>
                <IconButton label={`Copy the code of ${o.name}`} icon={<Copy />} onClick={() => void copy(outfitCode(o), 'Code copied. Send it to a friend.')} />
                <IconButton label={`Delete ${o.name}`} icon={<Trash2 />} onClick={() => { keepOutfits(outfits.filter((_, n) => n !== i)); toast(`Deleted “${o.name}”`, { action: { label: 'Undo', run: () => keepOutfits(outfits) } }) }} />
              </li>
            ))}
          </ul>
        </Row>
      )}
      <Row title="From a friend">
        <form className="studio-line" onSubmit={(e) => { e.preventDefault(); paste() }}><Field label="Theme code"><input value={code} autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} /></Field><Button type="submit" icon={<ClipboardPaste aria-hidden />} disabled={!code.trim()}>Wear it</Button></form>
        <p className="muted">A code holds only colours, fonts and shapes. Nothing you wrote is in it.</p>
      </Row>
    </>
  )
}

/** Goes in the footer: something new, or back to how it was. */
export function StudioTools() {
  const [before] = useState(() => outfitNow(''))
  const style = useStore(styleStore)
  const { bar: _bar, ...changes } = style
  const look = useStore(lookStore)
  const changed = look !== before.look || JSON.stringify(changes) !== JSON.stringify(before.style)
  return (
    <>
      <Button icon={<Dices aria-hidden />} onClick={(e) => { const from = e.currentTarget; reveal(() => wearOutfit(surprise()), from) }}>Surprise me</Button>
      {changed && <Button variant="ghost" onClick={(e) => { const from = e.currentTarget; reveal(() => wearOutfit(before), from) }}>Undo all</Button>}
      {Object.keys(changes).length > 0 && <Button variant="ghost" onClick={(e) => { const from = e.currentTarget; reveal(resetStyle, from) }}>Plain {LOOKS.find((l) => l.id === look)?.name}</Button>}
    </>
  )
}

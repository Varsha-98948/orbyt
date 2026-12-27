import { Plus } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { MAX_MODES, styleOf } from '../lib/modes'
import type { Mode, ModeInfo } from '../lib/types'
import { openDialog } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { useGlide } from './motion'
import { switchMode } from './reveal'

/** One line drawing each, so modes differ without their colour. */
const SIGNS: Record<string, ReactNode> = {
  bands: <><circle cx="12" cy="12" r="8" /><path d="M5 9.2h14M5 14.8h14" /></>,
  crescent: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16c3-2 4.4-4.8 4.4-8S15 6 12 4Z" fill="var(--p)" /></>,
  ring: <><circle cx="12" cy="12" r="5.4" /><path d="M7.2 14.7c-3 1.9-4.8 3.5-4.4 4.2.6 1 5.3-.9 10.4-4S22 8.2 21.3 7.1c-.4-.7-2.5-.1-5.3 1.2" /></>,
  moon: <><circle cx="10.5" cy="13.5" r="6.5" /><circle cx="19" cy="5" r="2" fill="var(--p)" /></>,
  star: <path d="M12 3c.7 5.6 3.4 8.3 9 9-5.6.7-8.3 3.4-9 9-.7-5.6-3.4-8.3-9-9 5.6-.7 8.3-3.4 9-9Z" />,
  comet: <><circle cx="16.2" cy="7.8" r="3.8" fill="var(--p)" /><path d="M11.5 8.5 3.5 16.5M15.5 12.5l-8 8M12.8 11.2 4 20" /></>,
  twins: <><circle cx="8" cy="14" r="5" /><circle cx="17" cy="8.5" r="3.5" fill="var(--p)" /></>,
  burst: <><circle cx="12" cy="12" r="3.6" fill="var(--p)" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" /></>,
  eclipse: <><circle cx="12" cy="12" r="8" /><circle cx="14.2" cy="10.2" r="5" fill="var(--p)" /></>,
  orbit: <><circle cx="12" cy="12" r="2.6" fill="var(--p)" /><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-32 12 12)" /></>,
}

/** A sign in a colour, for a mode that may not exist yet. */
export const Sign = ({ tone, symbol, className = '' }: { tone: string; symbol: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`glyph ${className}`} data-tone={tone} fill="none" stroke="var(--p)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{SIGNS[symbol] ?? SIGNS.orbit}</svg>
)

export function ModeGlyph({ mode, className }: { mode: Mode; className?: string }) {
  const { tone, symbol } = styleOf(useWorkspace().modes, mode)
  return <Sign tone={tone} symbol={symbol} className={className} />
}

export const ModeTag = ({ mode }: { mode: Mode }) => (
  <span className="mode-tag"><ModeGlyph mode={mode} />{mode}</span>
)

/** The Orbyt mark: something small going round something larger. */
export const OrbytMark = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={`mark ${className}`} fill="none" aria-hidden>
    <g><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" /><circle cx="18.4" cy="5.6" r="2.6" fill="currentColor" /></g>
  </svg>
)

export function ModePicker({ value, onChange, label = 'Mode' }: { value: Mode; onChange: (mode: Mode) => void; label?: string }) {
  const { modes } = useWorkspace()
  const name = useId()
  const ref = useGlide<HTMLDivElement>('label:has(:checked)')
  return (
    <fieldset className="field">
      <legend className="field-label">{label}</legend>
      <div className="mode-picker" ref={ref}>
        <i className="glide" aria-hidden />
        {modes.map((m) => (
          <label key={m.name}>
            <input type="radio" name={name} checked={m.name === value} onChange={() => onChange(m.name)} />
            <span><Sign tone={m.tone} symbol={m.symbol} /><b className="truncate">{m.name}</b></span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Every mode, one press away, and a place to make another. */
export function ModeSwitch({ onAdd }: { onAdd: () => void }) {
  const { modes, settings } = useWorkspace()
  const ref = useGlide<HTMLFieldSetElement>('label:has(:checked)')
  const cells = modes.length + (modes.length < MAX_MODES ? 1 : 0)
  return (
    <fieldset className="mode-switch" ref={ref} style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(2, cells))}, minmax(0, 1fr))` }}>
      <legend className="visually-hidden">Mode</legend>
      <i className="glide" aria-hidden />
      {modes.map((m) => (
        <label key={m.name} title={m.name}>
          <input type="radio" name="mode" checked={m.name === settings.active_mode} onChange={(e) => switchMode(m.name, e.target)} />
          <span><Sign tone={m.tone} symbol={m.symbol} /><b className="truncate">{m.name}</b></span>
        </label>
      ))}
      {modes.length < MAX_MODES && <button type="button" className="mode-add" aria-label="Add a mode" title="Add a mode" onClick={() => { onAdd(); openDialog({ type: 'mode' }) }}><span><Plus aria-hidden /><b>Add</b></span></button>}
    </fieldset>
  )
}

/** A small piece of the frame, in one mode’s colours. */
export const ModeCard = ({ name, tone, symbol, about }: ModeInfo & { about?: string }) => (
  <span className="mode-card sky" data-tone={tone}><i className="lit" aria-hidden /><Sign tone={tone} symbol={symbol} /><strong className="truncate">{name}</strong>{about && <small>{about}</small>}</span>
)

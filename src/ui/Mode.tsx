import { MODE_INFO } from '../lib/modes'
import { MODES, type Mode } from '../lib/types'
import { Segments } from './Field'

/** An orbit with its planet a quarter turn further on for each mode. */
export function ModeGlyph({ mode, colored = true, className = '' }: { mode: Mode; colored?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24" className={`glyph ${className}`} aria-hidden fill="none"
      style={colored ? { ['--glyph' as string]: `var(--${mode.toLowerCase()})` } : undefined}
    >
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" opacity="0.55" />
      <g style={{ rotate: `${MODE_INFO[mode].turn - 45}deg` }}>
        <circle cx="12" cy="4" r="3.6" fill="currentColor" />
      </g>
    </svg>
  )
}

export const ModeTag = ({ mode }: { mode: Mode }) => (
  <span className="mode-tag"><ModeGlyph mode={mode} />{mode}</span>
)

export function ModePicker({ value, onChange, label = 'Mode' }: { value: Mode; onChange: (mode: Mode) => void; label?: string }) {
  return (
    <Segments
      label={label} hideLabel={false} wide value={value} onChange={onChange}
      options={MODES.map((m) => ({ value: m, label: <><ModeGlyph mode={m} />{m}</> }))}
    />
  )
}

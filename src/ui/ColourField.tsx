import { Pipette, RotateCcw } from 'lucide-react'
import { useId, useState } from 'react'
import { isHex } from '../lib/color'

/** Any colour there is: from the picker, or typed in. `value` may be empty, which means “leave it to the theme”. */
export function ColourField({ label, value, shown, onChange, onClear, note }: { label: string; value: string | undefined; shown: string; onChange: (hex: string) => void; onClear?: () => void; note?: string }) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <div className="colour-field">
      <span className="colour-well" style={{ background: shown }}>
        <Pipette aria-hidden />
        <input type="color" aria-label={`${label}: pick any colour`} value={isHex(shown) ? shown : '#888888'} onChange={(e) => { setTyped(null); onChange(e.target.value) }} />
      </span>
      <span className="colour-name"><label htmlFor={id}>{label}</label>{note && <small>{note}</small>}</span>
      <input
        id={id} className="input input-compact" value={typed ?? value ?? ''} placeholder={onClear ? 'Theme’s' : '#7c5cff'} maxLength={7} spellCheck={false} autoComplete="off"
        onChange={(e) => { const text = e.target.value.trim(); setTyped(text); const hex = text.startsWith('#') ? text : `#${text}`; if (isHex(hex)) onChange(hex.toLowerCase()) }}
        onBlur={() => setTyped(null)}
      />
      {onClear && <button type="button" className="btn btn-ghost btn-icon btn-small" aria-label={`${label}: back to the theme’s`} title="Back to the theme’s" disabled={!value} onClick={onClear}><RotateCcw aria-hidden /></button>}
    </div>
  )
}

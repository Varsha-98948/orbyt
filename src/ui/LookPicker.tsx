import { Monitor, Moon, Sun } from 'lucide-react'
import { styleOf } from '../lib/modes'
import { useStore } from '../state/feedback'
import { LOOKS, lookStore, themeStore, type Theme } from '../state/ui'
import { useWorkspace } from '../state/workspace'
import { Segments } from './Field'
import { changeLook, changeTheme } from './reveal'

/** Every look, drawn small in its own paper, type and corners. */
export function LookPicker() {
  const look = useStore(lookStore)
  const theme = useStore(themeStore)
  const { modes, settings } = useWorkspace()
  const { tone } = styleOf(modes, settings.active_mode)
  return (
    <div className="looks-wrap">
      <Segments<Theme>
        label="Brightness" value={theme} onChange={(t) => changeTheme(t, document.activeElement)}
        options={[{ value: 'dark', label: <><Moon aria-hidden />Dark</> }, { value: 'light', label: <><Sun aria-hidden />Light</> }, { value: 'system', label: <><Monitor aria-hidden />Match device</> }]}
      />
      <fieldset className="looks">
        <legend className="visually-hidden">Theme</legend>
        {LOOKS.map((l) => (
          <label key={l.id} className="look">
            <input type="radio" name="look" checked={l.id === look} onChange={(e) => changeLook(l.id, e.target.nextElementSibling)} aria-label={l.name} aria-describedby={`look-${l.id}`} />
            <span className={`look-art look-art-${l.id}`} data-look={l.id} data-tone={tone} aria-hidden>
              <i className="look-sky" />
              <span className="look-sheet"><b>Aa</b><i /><i /><u /></span>
            </span>
            <strong>{l.name}</strong>
            <small id={`look-${l.id}`}>{l.about}</small>
          </label>
        ))}
      </fieldset>
    </div>
  )
}

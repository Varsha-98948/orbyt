import { Monitor, Moon, Sun } from 'lucide-react'
import { useStore } from '../state/feedback'
import { LOOKS, lookStore, themeStore, type Theme } from '../state/ui'
import { Segments } from './Field'
import { LookArt } from './LookArt'
import { changeLook, changeTheme } from './reveal'

export function Brightness() {
  const theme = useStore(themeStore)
  return (
    <Segments<Theme>
      label="Brightness" value={theme} onChange={(t) => changeTheme(t, document.activeElement)}
      options={[{ value: 'dark', label: <><Moon aria-hidden />Dark</> }, { value: 'light', label: <><Sun aria-hidden />Light</> }, { value: 'system', label: <><Monitor aria-hidden />Match device</> }]}
    />
  )
}

/** Every theme, seen through a small window: the quiet ones first. */
export function LookPicker() {
  const look = useStore(lookStore)
  useStore(themeStore)
  const shade = document.documentElement.dataset.theme
  return (
    <div className="looks-wrap">
      <Brightness />
      {[{ name: 'Simple', about: 'Good type, calm colour, no moving parts.', list: LOOKS.filter((l) => l.simple) }, { name: 'Worlds', about: 'Each with its own shapes, lettering and a scene that moves.', list: LOOKS.filter((l) => !l.simple) }].map((group) => (
        <fieldset className="looks-group" key={group.name}>
          <legend>{group.name} <small>{group.about}</small></legend>
          <div className="looks">
            {group.list.map((l) => (
              <label key={l.id} className="look">
                <input type="radio" name="look" checked={l.id === look} onChange={(e) => changeLook(l.id, e.target.nextElementSibling)} aria-label={l.name} aria-describedby={`look-${l.id}`} />
                <span className="look-art" data-look={l.id} data-theme={shade} aria-hidden><LookArt look={l.id} /></span>
                <strong>{l.name}</strong>
                <small id={`look-${l.id}`}>{l.about}</small>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

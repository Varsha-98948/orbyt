import { flushSync } from 'react-dom'
import { markDone } from '../state/firstSteps'
import { setLook, setTheme, themeStore, lookStore, type Look, type Theme } from '../state/ui'
import { actions, workspaceStore } from '../state/workspace'
import { still } from './motion'

/** Changes everything at once, with the new view opening in a circle from the control that was pressed. */
export function reveal(change: () => void, from?: Element | null) {
  if (still() || !document.startViewTransition || document.visibilityState === 'hidden') return change()
  const root = document.documentElement
  const at = from?.getBoundingClientRect()
  const x = at?.width ? at.left + at.width / 2 : window.innerWidth / 2
  const y = at?.width ? at.top + at.height / 2 : window.innerHeight / 2
  const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  root.style.setProperty('--reveal-at', `${x}px ${y}px`)
  root.style.setProperty('--reveal-size', `${far}px`)
  root.dataset.reveal = ''
  const transition = document.startViewTransition(() => flushSync(change))
  // A second change skips the first, which is not a problem to report.
  transition.ready.catch(() => {})
  transition.finished.catch(() => {}).finally(() => {
    if (current !== transition) return
    delete root.dataset.reveal
    root.removeEventListener('pointerdown', cutShort)
  })
  current = transition
  root.addEventListener('pointerdown', cutShort)
}
let current: ViewTransition | undefined

/** While the picture is changing the browser gives every press to the page itself. End the change and pass the press on. */
function cutShort(press: PointerEvent) {
  const root = document.documentElement
  if (press.target !== root) return
  current?.skipTransition()
  const pressed = document.elementFromPoint(press.clientX, press.clientY)
  if (!pressed || pressed === root) return
  // A swipe or a drag begins with the press itself, so that is passed on too, and not only the click after it.
  pressed.dispatchEvent(new PointerEvent('pointerdown', press))
  // A finger keeps reporting to where it came down.
  if (press.pointerType !== 'mouse') pressed.setPointerCapture(press.pointerId)
  const control = pressed.closest<HTMLElement>('button, a, label, input') ?? pressed
  root.addEventListener('click', (e) => {
    if (e.target !== root) return
    const under = document.elementFromPoint(e.clientX, e.clientY)
    if (under && control.contains(under) && control instanceof HTMLElement) control.click()
  }, { once: true })
}

export const changeLook = (look: Look, from?: Element | null) => {
  markDone('look')
  if (look !== lookStore.get()) reveal(() => setLook(look), from)
}
export const changeTheme = (theme: Theme, from?: Element | null) => { if (theme !== themeStore.get()) reveal(() => setTheme(theme), from) }
export const switchMode = (name: string, from?: Element | null) => {
  if (name !== workspaceStore.get().settings.active_mode) reveal(() => void actions.setMode(name), from)
}

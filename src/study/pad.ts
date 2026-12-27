import { createStore, toast, toastError } from '../state/feedback'

/** A small window that stays on top of ChatGPT and writes into one page. */
export interface Pad { pageId: string; view: Window; floating: boolean }
export const padStore = createStore<Pad | null>(null)

interface PictureInPicture { requestWindow: (options: { width: number; height: number }) => Promise<Window> }
/** What was asked last, so that the notepad can show it. `at` tells two equal questions apart. */
export const askedStore = createStore<{ question: string; about: string; long: boolean; at: number } | null>(null)

const pip = () => (window as unknown as { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture

/** Whether this browser can keep a window on top of the others. */
export const floats = () => Boolean(pip())

/** Must be called from a click or a key press; browsers open windows for nothing less. */
export async function openPad(pageId: string) {
  const open = padStore.get()
  // What was asked before belongs to another sitting.
  if (!open || open.view.closed || open.pageId !== pageId) askedStore.set(null)
  if (open && !open.view.closed) {
    padStore.set({ ...open, pageId })
    return open.view.focus()
  }
  const size = { width: 330, height: 440 }
  let view: Window | null = null
  let floating = true
  try {
    view = (await pip()?.requestWindow(size)) ?? null
  } catch {
    // Not allowed here. An ordinary window does the same without staying on top.
  }
  if (!view) {
    floating = false
    view = window.open('', 'orbyt-pad', `popup,width=${size.width},height=${size.height},left=${Math.max(0, window.screen.availWidth - size.width)},top=40`)
  }
  if (!view) return toastError('Your browser blocked the notepad window. Allow pop-ups for Orbyt, then try again.')
  dress(view)
  window.addEventListener('pagehide', closePad, { once: true })
  view.addEventListener('pagehide', () => padStore.set((p) => (p?.view === view ? null : p)))
  padStore.set({ pageId, view, floating })
  if (!floating) toast('The notepad opened in its own window. Put it beside ChatGPT.')
}
export const closePad = () => { const pad = padStore.get(); padStore.set(null); pad?.view.close() }

/** Gives the window the same styles, look and colours, and keeps them the same. */
function dress(view: Window) {
  const from = document.documentElement
  const to = view.document.documentElement
  to.lang = from.lang
  view.document.body.replaceChildren()
  const copyLook = () => {
    for (const name of ['data-theme', 'data-look', 'data-tone', 'data-motion', 'data-own-colours', 'style']) {
      const value = from.getAttribute(name)
      if (value === null) to.removeAttribute(name)
      else to.setAttribute(name, value)
    }
  }
  const copyStyles = (nodes: Iterable<Node>) => {
    for (const node of nodes) if (node instanceof Element && node.matches('style, link[rel="stylesheet"]')) view.document.head.append(view.document.importNode(node, true))
  }
  copyLook()
  view.document.head.replaceChildren()
  view.document.title = 'Orbyt notepad'
  copyStyles(document.head.children)
  const look = new MutationObserver(copyLook)
  look.observe(from, { attributes: true })
  const styles = new MutationObserver((changes) => { for (const c of changes) copyStyles(c.addedNodes) })
  styles.observe(document.head, { childList: true })
  view.addEventListener('pagehide', () => { look.disconnect(); styles.disconnect() })
}

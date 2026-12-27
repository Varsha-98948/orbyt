import { readClipboard } from '../editor/importText'
import type { Block } from '../lib/types'
import { toast } from '../state/feedback'
import { askedStore, padStore } from './pad'

/*
 * ChatGPT can’t be shown inside another site, and it cuts the tie to whoever opened it. So studying means
 * ChatGPT in a tab of its own, and a tiny notepad from Orbyt that stays on top of it (see pad.ts).
 */

/** As much as fits in an address, counted after it is written the way addresses are. */
const FITS = 6000
export const chatUrl = (question = '') => {
  const q = encodeURIComponent(question.trim())
  return `https://chatgpt.com/${q && q.length <= FITS ? `?q=${q}` : ''}`
}

/** Copies at once. Asking the clipboard politely takes a moment, and by then the new tab has the focus and it refuses. */
function put(text: string, view: Window) {
  const { document } = view
  const fill = (e: ClipboardEvent) => { e.clipboardData?.setData('text/plain', text); e.preventDefault(); e.stopImmediatePropagation() }
  document.addEventListener('copy', fill, true)
  let done = false
  try {
    done = document.execCommand('copy')
  } catch {
    // Not in this browser.
  }
  document.removeEventListener('copy', fill, true)
  if (!done) void view.navigator.clipboard?.writeText(text).catch(() => {})
}

/**
 * Opens ChatGPT in a tab with a question. ChatGPT brings back text that was typed there and never sent, and then
 * ignores the new question. So the question is copied as well, ready to be pasted over the old one. One that is too
 * long for an address is only copied. `about` is the part of it worth showing.
 */
export function openChat(question = '', from: Window = window, about = question) {
  const asked = question.trim()
  const url = chatUrl(asked)
  if (asked) {
    askedStore.set({ question: asked, about: about.trim(), long: !url.includes('?q='), at: Date.now() })
    put(asked, from)
  }
  from.open(url, '_blank', 'noopener,noreferrer')
}
/** Asks about some words on a page. An open notepad moves to that page, because that is where the answer belongs. */
export function askAbout(text: string, pageId: string) {
  const pad = padStore.get()
  if (pad && pad.pageId !== pageId) padStore.set({ ...pad, pageId })
  openChat(`Explain this to me as if I were studying it: ${text}`, window, text)
  toast(askedStore.get()?.long ? 'That is too long to send along, so it was copied. Paste it into ChatGPT.' : 'Your question is copied too. If ChatGPT still shows an old one, paste over it.')
}

/** The clipboard may give lines back with other ends than it was given. */
export const sameText = (a: string, b: string | null) => b !== null && a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim()

/** What was last copied, as blocks. Rich text first, because it keeps lists, tables and code apart. */
export async function readCopied(view: Window = window): Promise<{ blocks: Block[]; key: string }> {
  const [item] = await view.navigator.clipboard.read()
  const read = async (type: string) => (item?.types.includes(type) ? (await item.getType(type)).text() : '')
  const data: Record<string, string> = { 'text/html': await read('text/html'), 'text/plain': await read('text/plain') }
  return { blocks: readClipboard({ getData: (type) => data[type] ?? '' }), key: data['text/plain'] || data['text/html'] }
}
/** Only true once the reader has said yes before, so coming back never raises a question. */
export async function mayRead(view: Window = window): Promise<boolean> {
  try {
    return (await view.navigator.permissions.query({ name: 'clipboard-read' as PermissionName })).state === 'granted'
  } catch {
    return false
  }
}

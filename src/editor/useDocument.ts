import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { documents, type PageDocument } from './pageDocument'

/** Opens a page's document for as long as the component is on screen. Leaving saves first. */
export function useDocument(pageId: string) {
  const doc = useMemo(() => documents.open(pageId), [pageId])
  const state = useSyncExternalStore(doc.subscribe, doc.getState)
  useEffect(() => () => void documents.release(doc), [doc])
  return { doc, state }
}

const ASK_EVERY_MS = 5000
/** After this long without a movement or a key, stop asking, so that an open tab lets the database sleep. */
const PRESENT_MS = 120_000

/** Keeps a page that others can change up to date while someone is looking at it. */
export function useLiveSync(doc: PageDocument, on: boolean) {
  useEffect(() => {
    if (!on) return
    let seen = Date.now()
    const ask = () => { if (document.visibilityState === 'visible' && Date.now() - seen < PRESENT_MS) void doc.sync() }
    const present = () => {
      const away = Date.now() - seen >= PRESENT_MS
      seen = Date.now()
      if (away) ask()
    }
    const back = () => { if (document.visibilityState === 'visible') { seen = Date.now(); ask() } }
    const timer = setInterval(ask, ASK_EVERY_MS)
    const signs = ['pointermove', 'pointerdown', 'keydown'] as const
    for (const sign of signs) window.addEventListener(sign, present, { passive: true })
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      clearInterval(timer)
      for (const sign of signs) window.removeEventListener(sign, present)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [doc, on])
}

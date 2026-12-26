import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { documents } from './pageDocument'

/** Opens a page's document for as long as the component is on screen. Leaving saves first. */
export function useDocument(pageId: string) {
  const doc = useMemo(() => documents.open(pageId), [pageId])
  const state = useSyncExternalStore(doc.subscribe, doc.getState)
  useEffect(() => () => void documents.release(doc), [doc])
  return { doc, state }
}

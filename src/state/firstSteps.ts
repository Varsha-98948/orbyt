import { createStore, useStore } from './feedback'

/** Things only this device knows were done, for the list of first steps. */
type Done = 'tour' | 'look'
const KEY = 'orbyt:done'
const read = (): Done[] => {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').filter(Boolean) as Done[]
  } catch {
    return []
  }
}
const store = createStore<Done[]>(read())
export const useDone = () => useStore(store)
export function markDone(what: Done) {
  if (store.get().includes(what)) return
  store.set((all) => [...all, what])
  try {
    localStorage.setItem(KEY, store.get().join())
  } catch {
    // Remembered for this visit only.
  }
}

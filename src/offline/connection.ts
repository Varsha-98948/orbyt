import { createStore, useStore } from '../state/feedback'

/** Whether the last request got an answer. The browser's own idea of being online says nothing about the server. */
const reachableStore = createStore(true)
export const isReachable = reachableStore.get
export const useReachable = () => useStore(reachableStore)
export const onReachable = reachableStore.subscribe
export const noteReachable = (yes: boolean) => { if (reachableStore.get() !== yes) reachableStore.set(yes) }

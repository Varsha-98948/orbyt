import { api } from '../lib/api'
import type { Connection } from '../lib/types'
import { createStore, useStore } from './feedback'

/** Websites the user connected, and their calendar address. Null until asked for. */
export const connectionsStore = createStore<{ connections: Connection[]; calendar: string | null } | null>(null)
export const useConnections = () => useStore(connectionsStore)

export async function loadConnections(signal?: AbortSignal) {
  const { connections, calendar } = await api.connections.list(signal)
  connectionsStore.set({ connections, calendar })
}
export const putConnection = (c: Connection) =>
  connectionsStore.set((s) => ({ calendar: s?.calendar ?? null, connections: s?.connections.some((x) => x.id === c.id) ? s.connections.map((x) => (x.id === c.id ? c : x)) : [...(s?.connections ?? []), c] }))

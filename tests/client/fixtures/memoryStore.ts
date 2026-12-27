import type { Account, Operation, OperationStore } from '../../../src/offline/store'

/** Behaves like the device's own storage: it keeps copies, and outlives whoever wrote to it. */
export function memoryStore(): OperationStore & { size: () => number } {
  const kept = new Map<string, string>()
  let account: Account | null = null
  return {
    all: async (user) => [...kept.values()].map((v) => JSON.parse(v) as Operation).filter((o) => o.user === user),
    put: async (o) => void kept.set(`${o.user}/${o.id}`, JSON.stringify(o)),
    remove: async (user, id) => void kept.delete(`${user}/${id}`),
    account: async () => account,
    keepAccount: async (a) => { account = a },
    size: () => kept.size,
  }
}

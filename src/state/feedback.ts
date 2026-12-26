import { useSyncExternalStore } from 'react'

/** A tiny store for state that lives outside any one screen. */
export function createStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next
      for (const l of listeners) l()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
export const useStore = <T,>(store: { get: () => T; subscribe: (l: () => void) => () => void }) => useSyncExternalStore(store.subscribe, store.get)

export interface Toast {
  id: number
  kind: 'info' | 'error'
  message: string
  action?: { label: string; run: () => void }
}
export const toastStore = createStore<Toast[]>([])
let nextId = 1

export const dismissToast = (id: number) => toastStore.set((all) => all.filter((t) => t.id !== id))

export function toast(message: string, options: { kind?: Toast['kind']; action?: Toast['action'] } = {}) {
  const t: Toast = { id: nextId++, kind: options.kind ?? 'info', message, action: options.action }
  toastStore.set((all) => [...all.slice(-2), t])
  // Messages that need reading or acting on stay longer.
  setTimeout(() => dismissToast(t.id), t.kind === 'error' || t.action ? 10_000 : 4000)
}
export const toastError = (message: string) => toast(message, { kind: 'error' })

interface ConfirmRequest {
  id: number
  title: string
  body: string
  action: string
  danger?: boolean
  typeToConfirm?: string
  answer: (yes: boolean) => void
}
export const confirmStore = createStore<ConfirmRequest | null>(null)

export const confirm = (options: Omit<ConfirmRequest, 'id' | 'answer'>) =>
  new Promise<boolean>((resolve) => {
    confirmStore.get()?.answer(false)
    confirmStore.set({
      ...options,
      id: nextId++,
      answer: (yes) => {
        confirmStore.set(null)
        resolve(yes)
      },
    })
  })

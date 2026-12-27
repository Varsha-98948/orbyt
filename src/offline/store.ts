import { invoke } from '@tauri-apps/api/core'
import type { Block } from '../lib/types'
import { isDesktop } from '../lib/platform'

/** A change that has not reached the server yet. */
export interface Operation {
  /** Stays the same however often the change is sent, so the server carries it out once. */
  id: string
  /** Whose change it is. Nobody else's session ever reads or sends it. */
  user: string
  order: number
  at: string
  /** What it does, in words. */
  label: string
  /** The pages, tasks and deadlines it concerns. Later changes to the same ones wait for it. */
  about: string[]
  /** Whether it may already have arrived. */
  sent?: boolean
  /** Tries that the server answered with a fault of its own. */
  faults?: number
  /** Set when only the person can decide how it goes on. */
  problem?: { code: string; message: string; current?: Record<string, unknown> }
  /** The request to make. `base` is what the changed fields held before. */
  call?: { method: 'POST' | 'PATCH' | 'DELETE'; path: string; body: Record<string, unknown>; base?: Record<string, unknown> }
  /** The page that the request adds, so that it can be written in before it exists elsewhere. */
  makes?: { pageId: string; blocks: Block[] }
  /** Unsaved text of a page, with the version it started from. The open page saves it, not the queue. */
  text?: { pageId: string; blocks: Block[]; base?: Block[]; baseRevision: number }
  /** The tab that is still working on the text. */
  tab?: string
}

/** Just enough to take notes before the server can be reached. Removed when signing out. */
export interface Account { userId: string; name: string; mode: string }

export interface OperationStore {
  all: (user: string) => Promise<Operation[]>
  put: (operation: Operation) => Promise<void>
  remove: (user: string, id: string) => Promise<void>
  account: () => Promise<Account | null>
  keepAccount: (account: Account | null) => Promise<void>
}

/** In the desktop app: a SQLite file, reached through five fixed commands. See src-tauri/src/outbox.rs. */
const desktopStore: OperationStore = {
  all: async (user) => (await invoke<string[]>('outbox_all', { user })).map((body) => JSON.parse(body) as Operation),
  put: (operation) => invoke('outbox_put', { user: operation.user, id: operation.id, position: operation.order, body: JSON.stringify(operation) }),
  remove: (user, id) => invoke('outbox_remove', { user, id }),
  account: async () => JSON.parse((await invoke<string | null>('account_get')) ?? 'null') as Account | null,
  keepAccount: (account) => invoke('account_set', { body: account && JSON.stringify(account) }),
}

let opening: Promise<IDBDatabase> | null = null
const open = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('orbyt-outbox', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('operations', { keyPath: ['user', 'id'] }).createIndex('user', 'user')
      request.result.createObjectStore('meta')
    }
    request.onsuccess = () => {
      // Lets another tab with a newer Orbyt change the layout.
      request.result.onversionchange = () => { request.result.close(); opening = null }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  }).catch((err) => { opening = null; throw err }))

/** Resolves once the browser has stored the change, not merely accepted it. */
async function inStore<T>(name: 'operations' | 'meta', mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode)
    const request = work(tx.objectStore(name))
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

const browserStore: OperationStore = {
  all: (user) => inStore<Operation[]>('operations', 'readonly', (s) => s.index('user').getAll(user)),
  put: async (operation) => void (await inStore('operations', 'readwrite', (s) => s.put(operation))),
  remove: async (user, id) => void (await inStore('operations', 'readwrite', (s) => s.delete([user, id]))),
  account: async () => (await inStore<Account | undefined>('meta', 'readonly', (s) => s.get('account'))) ?? null,
  keepAccount: async (account) => void (await inStore<unknown>('meta', 'readwrite', (s) => (account ? s.put(account, 'account') : s.delete('account')) as IDBRequest<unknown>)),
}

export const deviceStore = isDesktop ? desktopStore : browserStore

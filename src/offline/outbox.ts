import { ApiError, request } from '../lib/http'
import type { Block } from '../lib/types'
import { createStore, toast, useStore } from '../state/feedback'
import { isReachable, onReachable } from './connection'
import { deviceStore, type Account, type Operation, type OperationStore } from './store'

/**
 * Changes made while Orbyt can't be reached.
 *
 *  - With a connection nothing is kept: every change goes straight to the server.
 *  - Without one, a change is stored on this device first and sent later, in the order it was made.
 *  - Each keeps one id for good, so sending it twice does it once.
 *  - One that the server refuses stays here until the person decides. Nothing is dropped silently.
 */

const RETRY_MS = [2000, 5000, 15_000, 30_000, 60_000]
/** A fault that lasts this long is not going away by itself. */
const MAX_FAULTS = 6
const TAB = crypto.randomUUID()

let store: OperationStore = deviceStore
let user = ''
const known = new Map<string, Operation>()
let lastOrder = 0
let timer: ReturnType<typeof setTimeout> | undefined
let tries = 0
let toldAt = 0

interface OutboxState { operations: Operation[]; syncing: boolean }
const outboxStore = createStore<OutboxState>({ operations: [], syncing: false })
export const useOutbox = () => useStore(outboxStore)
const publish = (syncing = outboxStore.get().syncing) => outboxStore.set({ operations: inOrder(), syncing })

const hooks = {
  /** Something reached the server: what is on screen may have to be read again. */
  done: async () => {},
  /** Saves text that was left behind by an earlier visit. */
  settleText: async (_pageId: string) => {},
}
export const onSync = (next: typeof hooks) => void Object.assign(hooks, next)

const inOrder = () => [...known.values()].sort((a, b) => a.order - b.order)
const calls = () => inOrder().filter((o) => o.call)
/** Waits for a decision about an earlier change to the same thing. */
const held = (o: Operation) => calls().some((x) => x.problem && x.order < o.order && x.about.some((id) => o.about.includes(id)))
const ready = () => calls().filter((o) => !o.problem && !held(o))

// Writing to the device. Only the newest state of each entry matters, so a slow write is never followed by outdated ones.
const wanted = new Map<string, Operation | null>()
const writing = new Map<string, Promise<void>>()
/** Changed here since the device was last read. */
const touched = new Set<string>()
function persist(owner: string, id: string, operation: Operation | null): Promise<void> {
  wanted.set(id, operation)
  touched.add(id)
  if (!operation) tearUp(id)
  const current = writing.get(id)
  if (current) return current
  const work = (async () => {
    while (wanted.has(id)) {
      const next = wanted.get(id)
      wanted.delete(id)
      await (next ? store.put(next) : store.remove(owner, id))
    }
    if (!leaving) tearUp(id)
  })().finally(() => writing.delete(id))
  writing.set(id, work)
  return work
}
const keep = (operation: Operation) => {
  known.set(operation.id, operation)
  return persist(operation.user, operation.id, operation)
}
const drop = (operation: Operation) => {
  known.delete(operation.id)
  return persist(operation.user, operation.id, null)
}

// The device stores in the background, which a page that is being closed can't wait for. So on the way out, whatever may
// not be stored yet is also written down in the browser's simpler storage, which is done at once. The next start reads it.
const notePrefix = (owner: string) => `orbyt:left:${owner}:`
/** What this tab has written down, and under which name. */
const noted = new Map<string, string>()
let leaving = false
function tearUp(id: string) {
  const key = noted.get(id)
  if (!key) return
  noted.delete(id)
  try { localStorage.removeItem(key) } catch { /* Then nothing was written either. */ }
}
/** @param gone Whether the page is closing. A hidden one may live on, and then goes on with its text itself. */
export function writeDown({ gone }: { gone: boolean }) {
  // Browsers say "hidden" once more after "closing", which changes nothing.
  leaving ||= gone
  for (const o of known.values()) {
    if (!writing.has(o.id) && !(o.text && inHand.has(o.id))) continue
    try {
      // Whether a request arrived can't be known any more, so the server is asked before it is repeated.
      localStorage.setItem(notePrefix(o.user) + o.id, JSON.stringify({ ...o, tab: leaving ? undefined : TAB, sent: o.call ? true : undefined } satisfies Operation))
      noted.set(o.id, notePrefix(o.user) + o.id)
    } catch {
      // Full or blocked. The device's own storage may still make it.
    }
  }
}
/** The page is back on screen. */
export function carryOn() {
  leaving = false
  for (const id of [...noted.keys()]) if (!writing.has(id)) tearUp(id)
}
async function adoptNotes(owner: string) {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith(notePrefix(owner)))
  if (!keys.length) return
  const open = await openTabs()
  for (const key of keys) {
    let o: Operation | null = null
    try { o = JSON.parse(localStorage.getItem(key) ?? 'null') as Operation | null } catch { /* Unreadable. */ }
    if (o?.tab && open.has(o.tab)) continue
    // Under its old name, so it takes the place of whatever was stored last.
    if (o?.id && o.user === owner) await keep({ ...o, tab: undefined })
    localStorage.removeItem(key)
  }
}

const nextOrder = () => (lastOrder = Math.max(lastOrder + 1, Date.now()))

async function read(owner: string) {
  await Promise.allSettled(writing.values())
  touched.clear()
  const all = await store.all(owner)
  if (owner !== user) return
  for (const id of [...known.keys()]) if (!touched.has(id)) known.delete(id)
  for (const o of all) if (!touched.has(o.id)) known.set(o.id, o)
  lastOrder = Math.max(lastOrder, ...all.map((o) => o.order))
}

/** Loads what this person has waiting on this device. */
export async function openOutbox(userId: string) {
  if (userId === user) return
  closeOutbox()
  user = userId
  claimTab()
  try {
    await read(userId)
    await adoptOldDrafts(userId)
    await adoptNotes(userId)
  } catch {
    // Storage is blocked, as in some private windows. Everything still works while there is a connection.
  }
  publish(false)
}
/** Forgets it in memory. It stays on the device for the next time this person signs in. */
export function closeOutbox() {
  clearTimeout(timer)
  user = ''
  tries = 0
  known.clear()
  publish(false)
}
/** Removes everything this person has waiting, after they deleted their data. */
export async function emptyOutbox() {
  await Promise.allSettled([...known.values()].map(drop))
  publish()
}

/** Unsaved text used to be kept in the browser's simpler storage. */
async function adoptOldDrafts(userId: string) {
  const prefix = `orbyt:draft:${userId}:`
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
    try {
      const { blocks, baseRevision } = JSON.parse(localStorage.getItem(key) ?? '') as { blocks: Block[]; baseRevision: number }
      if (Array.isArray(blocks) && typeof baseRevision === 'number') await keepText({ pageId: key.slice(prefix.length), blocks, baseRevision }, crypto.randomUUID(), { left: true })
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err
    }
    localStorage.removeItem(key)
  }
}

// Unsaved text. Written on every change, so the list on screen is only told when an entry comes or goes.
const inHand = new Set<string>()
export async function keepText(text: NonNullable<Operation['text']>, id: string, { left = false } = {}) {
  const before = known.get(id)
  if (!left) inHand.add(id)
  const saving = keep({ id, user, order: before?.order ?? nextOrder(), at: new Date().toISOString(), label: 'Text on a page', about: [text.pageId], text, tab: left ? undefined : TAB, problem: before?.problem })
  if (!before) publish()
  await saving
}
/** The page was closed. What is still stored under this name can be picked up again. */
export const letGo = (id: string) => void inHand.delete(id)
export function dropText(id: string) {
  inHand.delete(id)
  const o = known.get(id)
  if (!o) return
  void drop(o).catch(() => {})
  publish()
}
export function noteText(id: string, problem: Operation['problem']) {
  const o = known.get(id)
  if (!o || o.problem?.code === problem?.code) return
  void keep({ ...o, problem }).catch(() => {})
  publish()
}
/** Text for a page that nobody is working on any more. Another open tab saves its own. */
export async function leftText(pageId?: string): Promise<Operation[]> {
  const texts = inOrder().filter((o) => o.text && (!pageId || o.text.pageId === pageId))
  if (!texts.length) return []
  const open = await openTabs()
  return texts.filter((o) => (o.tab === TAB ? !inHand.has(o.id) : !o.tab || !open.has(o.tab)))
}

const tabName = (tab: string) => `orbyt:tab:${tab}`
let claimed = false
/** Held for as long as this tab lives, which is how the others know that it does. */
function claimTab() {
  if (claimed || !navigator.locks) return
  claimed = true
  void navigator.locks.request(tabName(TAB), () => new Promise(() => {})).catch(() => {})
}
async function openTabs() {
  const held = navigator.locks ? (await navigator.locks.query()).held ?? [] : []
  return new Set(held.map((l) => l.name?.replace(tabName(''), '')))
}

/** The page's first text, for a page that exists only on this device so far. */
export const newPageBlocks = (pageId: string) => calls().find((o) => o.makes?.pageId === pageId)?.makes?.blocks

export const unreachable = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504)

type Write = Pick<Operation, 'label' | 'about' | 'makes'> & NonNullable<Operation['call']>

/**
 * Makes a change on the server, or keeps it here when the server can't be reached.
 * Resolves with the answer, or with null when it was kept. Throws when the server refused it.
 */
export async function write<T>({ label, about, makes, ...call }: Write): Promise<T | null> {
  const id = crypto.randomUUID()
  let failure: unknown
  // Behind others, it waits its turn: it may build on them.
  if (!ready().length) {
    try {
      return await request<T>(call.path, { method: call.method, body: call.body, operation: { id, user } })
    } catch (err) {
      if (!user || !unreachable(err)) throw err
      failure = err
    }
  }
  const last = calls().at(-1)
  try {
    if (last?.call && !last.sent && !last.problem && !failure && last.call.method === 'PATCH' && call.method === 'PATCH' && last.call.path === call.path) {
      // Two changes to one thing in a row are one change, from the oldest value to the newest.
      await keep({ ...last, label, call: { ...call, body: { ...last.call.body, ...call.body }, base: { ...call.base, ...last.call.base } } })
    } else {
      await keep({ id, user, order: nextOrder(), at: new Date().toISOString(), label, about, makes, call, sent: Boolean(failure) })
    }
  } catch {
    known.delete(id)
    throw failure ?? new ApiError(0, 'offline', 'Orbyt can’t be reached, and this browser doesn’t let it keep changes on this device.')
  }
  publish()
  if (failure) {
    if (Date.now() - toldAt > 60_000) toast('Saved on this device. It syncs when Orbyt can be reached again.')
    toldAt = Date.now()
    retryLater()
  } else void sync()
  return null
}

/** Only while something waits, and not at all while the device itself says that it is offline. */
function retryLater() {
  clearTimeout(timer)
  if (navigator.onLine === false) return
  timer = setTimeout(() => void sync(), RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)])
}

let running: Promise<void> | null = null
let again = false
/** Sends what is waiting. Safe to call at any time, and from several tabs. */
export function sync(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await (navigator.locks && user ? navigator.locks.request(`orbyt:sync:${user}`, pass) : pass())
    } while (again)
  })().catch(() => {}).finally(() => { running = null })
  return running
}

async function pass() {
  const owner = user
  if (!owner) return
  clearTimeout(timer)
  // Another tab may have sent some of it, or added to it.
  await read(owner).catch(() => {})
  let arrived = 0
  publish(ready().length > 0)
  try {
    for (const { id } of calls()) {
      if (owner !== user) return
      const operation = known.get(id)
      if (!operation || operation.problem || held(operation)) continue
      try {
        await carryOut(operation)
        arrived++
        await drop(operation)
        tries = 0
      } catch (err) {
        if (!(err instanceof ApiError) || err.status === 401) return
        const faults = (operation.faults ?? 0) + (err.status >= 500 && !unreachable(err) ? 1 : 0)
        if (err.temporary && faults < MAX_FAULTS) {
          await keep({ ...known.get(id)!, faults })
          return retryLater()
        }
        await keep({ ...known.get(id)!, faults: 0, problem: { code: err.status === 404 ? 'gone' : err.code, message: err.message, current: err.data.current as Record<string, unknown> | undefined } })
      }
      publish()
    }
    for (const { text } of (await leftText()).filter((o) => !o.problem)) if (owner === user) await hooks.settleText(text!.pageId)
  } finally {
    publish(false)
    if (arrived && owner === user) {
      await hooks.done()
      if (!known.size) toast('Everything is synced')
    }
  }
}

async function carryOut(operation: Operation) {
  const { method, path, body, base } = operation.call!
  if (!path.startsWith('/api/workspace/')) throw new ApiError(400, 'invalid', 'This change can’t be sent.')
  // Noted before sending: if Orbyt is closed in the middle, the server has to be asked whether it arrived.
  if (!operation.sent) await keep({ ...operation, sent: true })
  const send = (changes: Record<string, unknown> = {}) =>
    request(path, { method, body: { ...body, ...changes, ...(base ? { base } : {}) }, operation: { id: operation.id, again: operation.sent, user: operation.user } })
  try {
    await send()
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    // Gone already is what was wanted.
    if (method === 'DELETE' && err.status === 404) return
    // Where a new page belongs may have been deleted meanwhile. The page itself matters more.
    if (operation.makes && (err.code === 'unknown_mode' || err.code === 'invalid_parent')) return void (await send({ parent_page_id: null, ...(err.code === 'unknown_mode' ? { mode: 'Personal' } : {}) }))
    throw err
  }
}

/** Sends a refused change once more. With `overwrite`, whatever is on the server gives way. */
export async function tryAgain(id: string, { overwrite = false } = {}) {
  const o = known.get(id)
  if (!o) return
  await keep({ ...o, problem: undefined, ...(overwrite && o.call ? { call: { ...o.call, base: undefined } } : {}) })
  publish()
  await sync()
}
/** What would go with a change that is given up: later ones that build on it. */
export const dependents = (id: string) => {
  const o = known.get(id)
  return o ? inOrder().filter((x) => x.order > o.order && x.about.some((a) => o.about.includes(a)) && (o.makes || !x.text)) : []
}
export async function giveUp(id: string) {
  const o = known.get(id)
  if (!o) return
  const others = o.makes ? dependents(id) : []
  await Promise.all([o, ...others].map(drop))
  publish()
  await hooks.done()
}

export const hasWaiting = () => known.size > 0
export const lastAccount = () => store.account().catch(() => null)
export const rememberAccount = (account: Account | null) => void store.keepAccount(account).catch(() => {})

window.addEventListener('online', () => { tries = 0; if (known.size) void sync() })
onReachable(() => { if (isReachable() && ready().length && !running) void sync() })

/** For tests. */
export const replaceStore = (next: OperationStore) => { store = next }

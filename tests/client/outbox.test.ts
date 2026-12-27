import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureHttp } from '../../src/lib/http'
import { closeOutbox, giveUp, onSync, openOutbox, replaceStore, sync, tryAgain, write } from '../../src/offline/outbox'
import type { Operation, OperationStore } from '../../src/offline/store'
import { memoryStore } from './fixtures/memoryStore'

interface Call { method: string; path: string; body: Record<string, unknown>; id: string | null; again: boolean }
const token = (sub: string) => `x.${btoa(JSON.stringify({ sub }))}.x`

let calls: Call[]
let answer: (call: Call) => Response | Promise<Response>
let store: OperationStore & { size: () => number }
let signedInAs: string
const ok = () => Response.json({ ok: true })
const refuse = (status: number, code: string, extra = {}) => Response.json({ ok: false, code, error: code, ...extra }, { status })
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const rename = (title: string, before = 'Old', id = 'p1') => write({ method: 'PATCH', path: `/api/workspace/pages/${id}`, body: { title }, base: { title: before }, label: `Rename to ${title}`, about: [id] })
const waiting = async (user = 'me') => (await store.all(user)).sort((a: Operation, b: Operation) => a.order - b.order)
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(async () => {
  vi.useFakeTimers()
  calls = []
  answer = ok
  signedInAs = 'me'
  store = memoryStore()
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>
    const call = { method: init.method!, path, body: JSON.parse((init.body as string) ?? '{}'), id: headers['X-Operation-Id'] ?? null, again: headers['X-Operation-Again'] === '1' }
    calls.push(call)
    return answer(call)
  })
  configureHttp({ getToken: async () => token(signedInAs), onSessionExpired: () => {} })
  onSync({ done: async () => {}, settleText: async () => {} })
  closeOutbox()
  replaceStore(store)
  await openOutbox('me')
})
afterEach(() => {
  closeOutbox()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('changes without a connection', () => {
  it('go straight to the server and leave nothing behind while there is one', async () => {
    expect(await rename('New')).toMatchObject({ ok: true })
    expect(calls).toHaveLength(1)
    // What the page was called before is only needed when time passes in between.
    expect(calls[0].body).toEqual({ title: 'New' })
    expect(store.size()).toBe(0)
  })

  it('are kept, survive a restart, and arrive in order under the same ids', async () => {
    answer = offline
    expect(await rename('First')).toBeNull()
    expect(await write({ method: 'POST', path: '/api/workspace/deadlines', body: { id: 'd1' }, label: 'Deadline', about: ['d1'] })).toBeNull()
    const ids = (await waiting()).map((o) => o.id)
    expect(ids).toHaveLength(2)
    closeOutbox()
    calls = []
    answer = ok
    await openOutbox('me')
    await sync()
    expect(calls.map((c) => c.id)).toEqual(ids)
    // The first may have arrived before, the second never left.
    expect(calls.map((c) => c.again)).toEqual([true, false])
    expect(calls[0].body).toEqual({ title: 'First', base: { title: 'Old' } })
    expect(store.size()).toBe(0)
  })

  it('are sent again by themselves after a passing problem, less and less often', async () => {
    answer = offline
    await rename('New')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.length).toBe(3) // At once, after 2 and after 7 seconds.
    answer = ok
    await vi.advanceTimersByTimeAsync(20_000)
    expect(store.size()).toBe(0)
    const before = calls.length
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(calls.length).toBe(before)
  })

  it('make one change of several to the same thing, from the oldest value to the newest', async () => {
    answer = offline
    await write({ method: 'POST', path: '/api/workspace/deadlines', body: {}, label: 'x', about: ['d'] })
    await rename('One')
    await rename('Two', 'One')
    expect((await waiting()).map((o) => [o.call?.body, o.call?.base])).toEqual([[{}, undefined], [{ title: 'Two' }, { title: 'Old' }]])
  })

  it('are refused, not lost, when the device can’t store them', async () => {
    answer = offline
    replaceStore({ ...store, put: () => Promise.reject(new Error('full')) })
    await expect(rename('New')).rejects.toMatchObject({ status: 0 })
  })
})

describe('changes the server refuses', () => {
  const conflict = () => refuse(409, 'changed_elsewhere', { current: { title: 'Theirs' } })
  beforeEach(async () => {
    answer = offline
    await rename('Mine')
    await rename('Other', 'Before', 'p2')
    await write({ method: 'PATCH', path: '/api/workspace/pages/p1/pin', body: { pinned: true }, label: 'Pin', about: ['p1'] })
    calls = []
  })

  it('wait for a decision, hold back what builds on them, and let the rest through', async () => {
    answer = (c) => (c.body.title === 'Mine' ? conflict() : ok())
    await sync()
    const left = await waiting()
    expect(left.map((o) => o.label)).toEqual(['Rename to Mine', 'Pin'])
    expect(left[0].problem).toMatchObject({ code: 'changed_elsewhere', current: { title: 'Theirs' } })
    // Not asked about again without an answer.
    calls = []
    await vi.advanceTimersByTimeAsync(600_000)
    await sync()
    expect(calls).toEqual([])
  })

  it('replace the newer version only when told to', async () => {
    answer = (c) => (c.body.base && c.body.title === 'Mine' ? conflict() : ok())
    await sync()
    const [first] = await waiting()
    calls = []
    await tryAgain(first.id, { overwrite: true })
    expect(calls[0]).toMatchObject({ id: first.id, body: { title: 'Mine' } })
    expect(calls[0].body).not.toHaveProperty('base')
    expect(store.size()).toBe(0)
  })

  it('can be given up', async () => {
    answer = (c) => (c.body.title === 'Mine' ? conflict() : ok())
    await sync()
    const [first] = await waiting()
    await giveUp(first.id)
    expect((await waiting()).map((o) => o.label)).toEqual(['Pin'])
  })

  it('stop trying after a fault on the server that stays', async () => {
    answer = () => refuse(500, 'oops')
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect((await waiting())[0].problem?.code).toBe('oops')
    expect(calls.length).toBeLessThan(40)
  })
})

describe('whose changes they are', () => {
  it('stay with the person who made them', async () => {
    answer = offline
    await rename('Mine')
    answer = ok
    calls = []
    signedInAs = 'you'
    await openOutbox('you')
    await sync()
    expect(calls).toEqual([])
    expect(await waiting()).toHaveLength(1)
    signedInAs = 'me'
    await openOutbox('me')
    await sync()
    expect(calls).toHaveLength(1)
  })

  it('are not sent when another account has signed in from another tab', async () => {
    answer = offline
    await rename('Mine')
    answer = ok
    calls = []
    signedInAs = 'you'
    await sync()
    await expect(rename('Direct')).resolves.toBeNull()
    expect(calls).toEqual([])
    expect(await waiting()).toHaveLength(2)
  })
})

it('puts a new page in Personal when its mode is gone', async () => {
  answer = offline
  await write({ method: 'POST', path: '/api/workspace/pages', body: { id: 'n', mode: 'College', parent_page_id: 'x' }, label: 'New', about: ['n'], makes: { pageId: 'n', blocks: [] } })
  answer = (c) => (c.body.mode === 'College' ? refuse(400, 'unknown_mode') : ok())
  await sync()
  await settle()
  expect(calls.at(-1)!.body).toMatchObject({ id: 'n', mode: 'Personal', parent_page_id: null })
  expect(store.size()).toBe(0)
})

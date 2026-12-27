import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureHttp } from '../../src/lib/http'
import { carryOn, closeOutbox, dropText, giveUp, keepText, leftText, onSync, openOutbox, replaceStore, sync, tryAgain, write, writeDown } from '../../src/offline/outbox'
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

describe('a page that is left before the device has stored everything', () => {
  const words = (content: string) => ({ pageId: 'p1', blocks: [{ id: 'b', type: 'paragraph' as const, content, properties: {} }], baseRevision: 3 })
  const notes = () => Object.keys(localStorage).filter((k) => k.startsWith('orbyt:left:'))
  let abort: ((why: Error) => void)[] = []
  /** Storage that has not finished yet when the page goes away, which then breaks it off. */
  const slow = () => replaceStore({ ...store, put: () => new Promise((_, reject) => abort.push(reject)) })
  /** The next start: a new page, and storage that works. */
  const restart = async (user = 'me') => {
    closeOutbox()
    replaceStore(store)
    abort.forEach((f) => f(new Error('the page is gone')))
    abort = []
    await settle()
    await openOutbox(user)
  }
  beforeEach(() => { localStorage.clear(); carryOn() })
  afterEach(carryOn)

  it('finds the last words again, once, in place of older ones', async () => {
    await keepText(words('old'), 't1')
    slow()
    void keepText(words('old and new'), 't2').catch(() => {})
    void keepText(words('newest'), 't2').catch(() => {})
    writeDown({ gone: true })
    // Browsers report the page as hidden after it was closed.
    writeDown({ gone: false })
    expect(notes()).toHaveLength(2)
    await restart()
    expect(notes()).toEqual([])
    expect((await waiting()).map((o) => [o.id, o.text?.blocks[0].content, o.tab])).toEqual([['t1', 'old', undefined], ['t2', 'newest', undefined]])
    expect(await leftText('p1')).toHaveLength(2)
  })

  it('leaves nothing behind when the page stays or its text arrives', async () => {
    await keepText(words('a'), 't1')
    writeDown({ gone: false })
    expect(notes()).toHaveLength(1)
    carryOn()
    expect(notes()).toEqual([])
    writeDown({ gone: true })
    dropText('t1')
    await settle()
    expect(notes()).toEqual([])
    await restart()
    expect(await waiting()).toEqual([])
  })

  it('asks the server before repeating a change', async () => {
    answer = offline
    slow()
    void rename('New').catch(() => {})
    await settle()
    writeDown({ gone: true })
    answer = ok
    calls = []
    await restart()
    await sync()
    expect(calls).toMatchObject([{ again: true, body: { title: 'New' } }])
  })

  it('shows it to nobody else', async () => {
    slow()
    void keepText(words('private'), 't1').catch(() => {})
    writeDown({ gone: true })
    await restart('you')
    expect(await waiting('you')).toEqual([])
    expect(notes()).toHaveLength(1)
    await restart('me')
    expect(await waiting('me')).toHaveLength(1)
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

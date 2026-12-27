import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureHttp } from '../../src/lib/http'
import { newBlock } from '../../src/editor/blocks'
import { PageDocument, documents, guardUnsavedText } from '../../src/editor/pageDocument'
import type { Block } from '../../src/lib/types'
import { closeOutbox, hasWaiting, openOutbox, replaceStore } from '../../src/offline/outbox'
import { memoryStore } from './fixtures/memoryStore'

/** Stands in for the server, with the same version rules. Its real behaviour is covered by the server tests. */
class FakeServer {
  blocks: Block[] = [newBlock('paragraph', 'original')]
  revision = 3
  saves: { blocks: Block[]; keepalive?: boolean }[] = []
  revisions: Block[][] = []
  active = 0
  maxActive = 0
  latency = 10
  fail: null | (() => Response | Promise<Response>) = null
  loseAnswer = false

  fetch = async (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: object) => new Response(JSON.stringify({ ok: status < 400, ...body }), { status })
    if (init.method === 'PUT') {
      this.active++
      this.maxActive = Math.max(this.maxActive, this.active)
      try {
        await new Promise((r) => setTimeout(r, this.latency))
        if (this.fail) return await this.fail()
        const body = JSON.parse(init.body as string)
        this.saves.push({ blocks: body.blocks, keepalive: init.keepalive })
        if (body.base_revision !== this.revision) return json(409, { code: 'page_conflict', error: 'x', current: { blocks: this.blocks, revision: this.revision } })
        this.blocks = body.blocks
        this.revision++
        if (this.loseAnswer) { this.loseAnswer = false; throw new TypeError('network') }
        return json(200, { blocks: this.blocks, revision: this.revision, preview: '', savedAt: '' })
      } finally {
        this.active--
      }
    }
    if (url.endsWith('/revisions')) { this.revisions.push(JSON.parse(init.body as string).blocks); return json(201, { revision: {} }) }
    if (this.fail) return await this.fail()
    return json(200, { blocks: this.blocks, revision: this.revision })
  }
}

let server: FakeServer
let doc: PageDocument
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const error500 = () => new Response(JSON.stringify({ ok: false, error: 'Something went wrong' }), { status: 500 })
const open = async () => {
  const d = new PageDocument('page')
  const loading = d.load()
  await vi.advanceTimersByTimeAsync(50)
  await loading
  return d
}
const type = (content: string, d = doc) => d.edit([{ ...d.getState().blocks[0], content }, ...d.getState().blocks.slice(1)])
const stored = () => server.blocks.map((b) => b.content).join('|')

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  closeOutbox()
  replaceStore(memoryStore())
  await openOutbox('user')
  server = new FakeServer()
  vi.stubGlobal('fetch', server.fetch)
  configureHttp({ getToken: async () => 'token', onSessionExpired: () => {} })
  doc = await open()
})
afterEach(() => {
  doc.dispose()
  documents.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('saving', () => {
  it('saves once after a burst of typing', async () => {
    for (const s of ['h', 'he', 'hel', 'hell', 'hello']) { type(s); await vi.advanceTimersByTimeAsync(100) }
    expect(doc.getState().save).toBe('unsaved')
    await vi.advanceTimersByTimeAsync(1000)
    expect(server.saves).toHaveLength(1)
    expect(stored()).toBe('hello')
    expect(doc.getState().save).toBe('saved')
  })

  it('does not save when nothing changed', async () => {
    await vi.advanceTimersByTimeAsync(5000)
    expect(server.saves).toHaveLength(0)
  })

  it('keeps text typed just before leaving the page', async () => {
    const d = documents.open('page')
    await vi.advanceTimersByTimeAsync(50)
    const close = d.subscribe(() => {})
    type('last words', d)
    close()
    void documents.release(d)
    await vi.advanceTimersByTimeAsync(50)
    expect(stored()).toBe('last words')
    expect(documents.peek('page')).toBeUndefined()
  })

  it('sends one save at a time on a slow network, ending with the latest text', async () => {
    server.latency = 3000
    for (let i = 0; i < 20; i++) { type(`v${i}`); await vi.advanceTimersByTimeAsync(400) }
    await vi.advanceTimersByTimeAsync(20_000)
    expect(server.maxActive).toBe(1)
    expect(stored()).toBe('v19')
    expect(doc.getState().save).toBe('saved')
  })

  it('saves with a request that outlives the tab when it is closed', async () => {
    const stop = guardUnsavedText()
    const d = documents.open('page')
    await vi.advanceTimersByTimeAsync(50)
    type('closing', d)
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    expect(leave.defaultPrevented).toBe(true)
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(50)
    expect(server.saves[0].keepalive).toBe(true)
    expect(stored()).toBe('closing')
    const calm = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(calm)
    expect(calm.defaultPrevented).toBe(false)
    stop()
  })
})

describe('when saving fails', () => {
  it('keeps the text, reports the problem and retries by itself', async () => {
    server.fail = error500
    type('important')
    await vi.advanceTimersByTimeAsync(800)
    expect(doc.getState()).toMatchObject({ save: 'error', saveError: 'Something went wrong' })
    expect(doc.getState().blocks[0].content).toBe('important')
    expect(stored()).toBe('original')
    server.fail = null
    await vi.advanceTimersByTimeAsync(3000)
    expect(stored()).toBe('important')
    expect(doc.getState().save).toBe('saved')
  })

  it('can be retried by hand', async () => {
    server.fail = error500
    type('again')
    await vi.advanceTimersByTimeAsync(800)
    server.fail = null
    void doc.retry()
    await vi.advanceTimersByTimeAsync(20)
    expect(stored()).toBe('again')
  })

  it('works through going offline and coming back, including typing meanwhile', async () => {
    server.fail = offline
    type('one')
    await vi.advanceTimersByTimeAsync(800)
    expect(doc.getState().save).toBe('offline')
    type('one two')
    await vi.advanceTimersByTimeAsync(800)
    server.fail = null
    await vi.advanceTimersByTimeAsync(30_000)
    expect(stored()).toBe('one two')
  })

  it('restores unsaved text after the browser is refreshed', async () => {
    server.fail = offline
    type('before refresh')
    await vi.advanceTimersByTimeAsync(800)
    doc.dispose()
    server.fail = null
    doc = await open()
    expect(doc.getState().blocks[0].content).toBe('before refresh')
    await vi.advanceTimersByTimeAsync(100)
    expect(stored()).toBe('before refresh')
    expect(hasWaiting()).toBe(false)
  })

  it('recognises its own save when only the answer was lost', async () => {
    server.loseAnswer = true
    type('arrived')
    await vi.advanceTimersByTimeAsync(4000)
    expect(doc.getState()).toMatchObject({ save: 'saved' })
    expect(doc.getState().conflict).toBeUndefined()
    expect(stored()).toBe('arrived')
  })

  it('never becomes editable, or saves, if loading failed', async () => {
    server.fail = error500
    const d = await open()
    expect(d.getState().status).toBe('error')
    d.edit([newBlock('paragraph', 'oops')])
    await vi.advanceTimersByTimeAsync(5000)
    expect(server.saves).toHaveLength(0)
    server.fail = null
    void d.load()
    await vi.advanceTimersByTimeAsync(20)
    expect(d.getState().status).toBe('ready')
  })
})

describe('when the page changed somewhere else', () => {
  const changeElsewhere = (content: string) => {
    server.blocks = [{ ...server.blocks[0], content }, ...server.blocks.slice(1)]
    server.revision++
  }

  it('stops and shows both versions instead of overwriting', async () => {
    changeElsewhere('theirs')
    type('mine')
    await vi.advanceTimersByTimeAsync(800)
    expect(doc.getState().save).toBe('conflict')
    expect(doc.getState().conflict!.blocks[0].content).toBe('theirs')
    expect(doc.getState().blocks[0].content).toBe('mine')
    expect(stored()).toBe('theirs')
    type('mine, still typing')
    await vi.advanceTimersByTimeAsync(5000)
    expect(stored()).toBe('theirs')
  })

  it('can keep mine', async () => {
    changeElsewhere('theirs')
    type('mine')
    await vi.advanceTimersByTimeAsync(800)
    void doc.resolveConflict('mine')
    await vi.advanceTimersByTimeAsync(50)
    expect(stored()).toBe('mine')
    expect(doc.getState()).toMatchObject({ save: 'saved', conflict: undefined })
  })

  it('can use theirs, keeping mine in history', async () => {
    changeElsewhere('theirs')
    type('mine')
    await vi.advanceTimersByTimeAsync(800)
    void doc.resolveConflict('theirs')
    await vi.advanceTimersByTimeAsync(50)
    expect(doc.getState().blocks[0].content).toBe('theirs')
    expect(server.revisions[0][0].content).toBe('mine')
    expect(doc.getState().save).toBe('saved')
  })

  it('merges changes to different blocks without asking', async () => {
    server.blocks = [newBlock('paragraph', 'a'), newBlock('checklist', 'task')]
    doc = await open()
    server.blocks = [server.blocks[0], { ...server.blocks[1], properties: { checked: true } }]
    server.revision++
    type('a, edited')
    await vi.advanceTimersByTimeAsync(2000)
    expect(stored()).toBe('a, edited|task')
    expect(server.blocks[1].properties.checked).toBe(true)
    expect(doc.getState().save).toBe('saved')
  })

  it('asks when an unsaved draft is older than the page', async () => {
    server.fail = offline
    type('draft')
    await vi.advanceTimersByTimeAsync(800)
    doc.dispose()
    server.fail = null
    changeElsewhere('newer')
    doc = await open()
    expect(doc.getState().save).toBe('conflict')
    expect(stored()).toBe('newer')
  })

  it('still asks after more was typed during the conflict and the browser was refreshed', async () => {
    server.fail = offline
    type('draft')
    await vi.advanceTimersByTimeAsync(800)
    doc.dispose()
    server.fail = null
    changeElsewhere('newer')
    doc = await open()
    type('draft, and more')
    await vi.advanceTimersByTimeAsync(50)
    doc.dispose()
    doc = await open()
    expect(doc.getState()).toMatchObject({ save: 'conflict' })
    expect(doc.getState().blocks[0].content).toBe('draft, and more')
    expect(stored()).toBe('newer')
  })

  it('merges an unsaved draft with a newer page when they touch different parts', async () => {
    server.blocks = [newBlock('paragraph', 'a'), newBlock('paragraph', 'b')]
    doc = await open()
    server.fail = offline
    type('a, mine')
    await vi.advanceTimersByTimeAsync(800)
    doc.dispose()
    server.fail = null
    server.blocks = [server.blocks[0], { ...server.blocks[1], content: 'b, theirs' }]
    server.revision++
    doc = await open()
    await vi.advanceTimersByTimeAsync(100)
    expect(stored()).toBe('a, mine|b, theirs')
  })

  it('opens a page without a connection when text of it is waiting', async () => {
    server.fail = offline
    type('on the train')
    await vi.advanceTimersByTimeAsync(800)
    doc.dispose()
    doc = await open()
    expect(doc.getState()).toMatchObject({ status: 'ready', save: 'offline' })
    type('on the train, still')
    server.fail = null
    await vi.advanceTimersByTimeAsync(6000)
    expect(stored()).toBe('on the train, still')
  })
})

describe('undo and redo', () => {
  const now = () => doc.getState().blocks.map((b) => b.content).join('|')
  const letters = (text: string) => { for (let i = 1; i <= text.length; i++) doc.edit([{ ...doc.getState().blocks[0], content: text.slice(0, i) }], { typingIn: 'a' }) }
  it('takes back a run of typing in one step, saves the result, and can bring it back', async () => {
    letters('hello')
    expect(doc.getState()).toMatchObject({ canUndo: true, canRedo: false })
    doc.undo()
    expect(now()).toBe('original')
    expect(doc.getState()).toMatchObject({ canUndo: false, canRedo: true })
    await vi.advanceTimersByTimeAsync(2000)
    expect(stored()).toBe('original')
    doc.redo()
    expect(now()).toBe('hello')
    await vi.advanceTimersByTimeAsync(2000)
    expect(stored()).toBe('hello')
  })
  it('keeps separate steps apart and forgets what was undone after a new change', () => {
    type('one'); type('two')
    doc.undo()
    expect(now()).toBe('one')
    type('three')
    expect(doc.getState().canRedo).toBe(false)
    doc.undo(); doc.undo()
    expect(now()).toBe('original')
    expect(doc.undo()).toBeUndefined()
  })
  it('gives the cursor its place back', () => {
    doc.edit([{ ...doc.getState().blocks[0], content: 'x' }], { focus: { id: 'b', at: 3 } })
    expect(doc.undo()).toEqual({ id: 'b', at: 3 })
  })
})

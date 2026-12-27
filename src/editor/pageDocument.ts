import { api } from '../lib/api'
import { ApiError, errorMessage } from '../lib/http'
import type { Block } from '../lib/types'
import { carryOn, dropText, keepText, leftText, letGo, newPageBlocks, noteText, writeDown } from '../offline/outbox'
import type { Operation } from '../offline/store'
import { mergeBlocks, newBlock, sameBlocks } from './blocks'

/**
 * The open copy of a page and everything that keeps it safe.
 *
 *  - One save at a time. Typing during a save starts another when the first finishes.
 *  - Every save names the version it is based on, so the server refuses it if the page moved on.
 *  - Unsaved text is also kept on this device until the server confirms it.
 *  - A document lives outside React, so leaving the screen never cancels a save.
 */

const SAVE_DELAY_MS = 700
const RETRY_MS = [2000, 5000, 15_000, 30_000]
/** Browsers refuse larger bodies while a tab is closing. */
const KEEPALIVE_LIMIT = 60_000

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'error' | 'conflict'

export interface DocumentState {
  status: 'loading' | 'ready' | 'error'
  loadError?: string
  notFound?: boolean
  blocks: Block[]
  save: SaveState
  saveError?: string
  /** The newer version found on the server while this copy has other changes. */
  conflict?: { blocks: Block[]; revision: number }
  canUndo: boolean
  canRedo: boolean
}

/** Where the cursor was, and how far the selection reached. */
export interface Focus { id: string; at: number; to?: number }
interface Snapshot { blocks: Block[]; focus?: Focus }
const HISTORY = 200
/** Typing without a longer pause than this is taken back in one go. */
const TYPING_MS = 1200

const GONE = 'This page is in the trash or was deleted. Your text is kept on this device.'

const withContent = (blocks: Block[]) => (blocks.length ? blocks : [newBlock()])
const strip = (blocks: Block[]): Block[] => blocks.map(({ id, type, content, properties }) => ({ id, type, content, properties: properties ?? {} }))

export class PageDocument {
  readonly pageId: string
  /** Names the unsaved text of this page on this device. */
  private draftId: string = crypto.randomUUID()
  /** During a conflict: the version this copy grew out of, so that its text is never mistaken for a change to the newer one. */
  private origin: { base?: Block[]; revision: number } | null = null
  private state: DocumentState = { status: 'loading', blocks: [], save: 'saved', canUndo: false, canRedo: false }
  private listeners = new Set<() => void>()
  private revision = 0
  /** The content of `revision`, as last confirmed by the server. */
  private base: Block[] = []
  private editCount = 0
  private savedCount = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private inFlight: Promise<void> | null = null
  private loading: Promise<void> | null = null
  // Undo covers the whole page, because one action often changes several blocks. It lives here, so it also knows what was added from the notepad.
  private past: Snapshot[] = []
  private future: Snapshot[] = []
  private typing: { in: string; at: number } | null = null
  onSaved?: (pageId: string, preview: string) => void
  onTitle?: (pageId: string, title: string) => void

  constructor(pageId: string) {
    this.pageId = pageId
  }

  getState = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  get isOpen() {
    return this.listeners.size > 0
  }
  get hasUnsaved() {
    return this.state.status === 'ready' && this.editCount !== this.savedCount
  }

  private set(changes: Partial<DocumentState>) {
    this.state = { ...this.state, ...changes }
    for (const listener of this.listeners) listener()
  }

  load(): Promise<void> {
    this.loading ??= this.doLoad().finally(() => (this.loading = null))
    return this.loading
  }

  private async doLoad() {
    if (this.state.status === 'error') this.set({ status: 'loading' })
    let loaded: { blocks: Block[]; revision: number; title?: string }
    const made = newPageBlocks(this.pageId)
    const draft = (await leftText(this.pageId))[0]
    try {
      // A page that exists only on this device so far starts from what was put on it.
      loaded = made ? { blocks: made, revision: 0 } : await api.pages.blocks(this.pageId)
    } catch (err) {
      const offline = err instanceof ApiError && err.temporary
      // Text that is waiting here can go on being written, on top of the version it started from.
      if (this.state.status !== 'ready' && offline && draft?.text?.base) {
        this.accept({ blocks: draft.text.base, revision: draft.text.baseRevision })
        this.adopt(draft)
        this.set({ save: 'offline' })
        return this.schedule(RETRY_MS[0])
      }
      if (draft && err instanceof ApiError && err.status === 404) noteText(draft.id, { code: 'gone', message: GONE })
      // An editor that could not load must never be editable: saving it would replace the real page.
      if (this.state.status !== 'ready') {
        this.set({ status: 'error', loadError: errorMessage(err), notFound: err instanceof ApiError && err.status === 404 })
      }
      return
    }
    if (this.hasUnsaved || this.inFlight) return
    if (loaded.title !== undefined) this.onTitle?.(this.pageId, loaded.title)
    this.accept(loaded)
    if (!draft?.text) return
    const { blocks, base, baseRevision } = draft.text
    if (sameBlocks(blocks, this.base)) return dropText(draft.id)

    // Text from an earlier visit that never reached the server.
    const merged = baseRevision === loaded.revision ? blocks : base && mergeBlocks(base, blocks, this.base)
    this.adopt(draft)
    if (merged) {
      this.set({ blocks: merged, save: 'unsaved' })
      void this.flush()
    } else {
      this.origin = { base, revision: baseRevision }
      this.set({ save: 'conflict', conflict: { blocks: withContent(this.base), revision: loaded.revision } })
      noteText(draft.id, { code: 'page_conflict', message: 'The page was also changed somewhere else.' })
    }
  }
  private adopt({ id, text }: Operation) {
    this.draftId = id
    this.editCount++
    this.set({ blocks: text!.blocks, save: 'unsaved' })
  }

  private accept({ blocks, revision }: { blocks: Block[]; revision: number }) {
    this.revision = revision
    this.base = strip(blocks)
    this.origin = null
    this.savedCount = this.editCount
    this.failures = 0
    this.forgetHistory()
    this.set({
      status: 'ready', blocks: withContent(this.base), save: 'saved', saveError: undefined, conflict: undefined, loadError: undefined,
    })
  }

  /**
   * Records a change made by the user. `typingIn` names the field being typed in, so that a run of letters counts
   * as one step; `focus` is where the cursor was.
   */
  edit(blocks: Block[], { typingIn, focus }: { typingIn?: string; focus?: Focus } = {}) {
    if (this.state.status !== 'ready') return
    const now = Date.now()
    if (!typingIn || this.typing?.in !== typingIn || now - this.typing.at > TYPING_MS) this.past = [...this.past.slice(1 - HISTORY), { blocks: this.state.blocks, focus }]
    this.typing = typingIn ? { in: typingIn, at: now } : null
    this.future = []
    this.change(blocks)
  }
  undo = () => this.step(this.past, this.future)
  redo = () => this.step(this.future, this.past)
  /** Returns where the cursor belongs afterwards. */
  private step(from: Snapshot[], to: Snapshot[]): Focus | undefined {
    const snapshot = this.state.status === 'ready' ? from.pop() : undefined
    if (!snapshot) return
    to.push({ blocks: this.state.blocks, focus: snapshot.focus })
    this.typing = null
    this.change(snapshot.blocks)
    return snapshot.focus
  }
  /** Going back past a version that came from elsewhere would undo someone else’s work. */
  private forgetHistory() {
    this.past = []
    this.future = []
    this.typing = null
    if (this.state.canUndo || this.state.canRedo) this.set({ canUndo: false, canRedo: false })
  }

  private change(next: Block[]) {
    const history = { blocks: next, canUndo: this.past.length > 0, canRedo: this.future.length > 0 }
    this.editCount++
    this.writeDraft(next)
    if (this.state.conflict) return this.set(history)
    this.set({ ...history, save: this.inFlight ? 'saving' : 'unsaved' })
    this.schedule(SAVE_DELAY_MS)
  }

  private schedule(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), ms)
  }

  /** Saves now if there is anything to save. Resolves when the attempt has finished. */
  async flush({ closing = false } = {}): Promise<void> {
    clearTimeout(this.timer)
    if (!this.hasUnsaved || this.state.conflict) return this.inFlight ?? undefined
    if (this.inFlight) {
      await this.inFlight
      return this.hasUnsaved && this.state.save !== 'error' && this.state.save !== 'offline' ? this.flush({ closing }) : undefined
    }
    this.inFlight = this.save(closing).finally(() => {
      this.inFlight = null
    })
    await this.inFlight
    if (this.hasUnsaved && this.state.save === 'saving') this.set({ save: 'unsaved' })
    if (this.hasUnsaved && this.state.save === 'unsaved') this.schedule(0)
  }

  private async save(closing: boolean, options: { replaceConflict?: boolean } = {}) {
    // It has to arrive there itself first.
    if (newPageBlocks(this.pageId)) return this.set({ save: 'offline' })
    const sentCount = this.editCount
    const sent = strip(this.state.blocks)
    this.set({ save: 'saving', saveError: undefined })
    try {
      const body = { base_revision: this.revision, blocks: sent, ...(options.replaceConflict ? { replace_conflict: true } : {}) }
      const keepalive = closing && new Blob([JSON.stringify(body)]).size < KEEPALIVE_LIMIT
      const saved = await api.pages.saveBlocks(this.pageId, body, { keepalive })
      this.revision = saved.revision
      this.base = strip(saved.blocks)
      this.savedCount = sentCount
      this.failures = 0
      this.adoptIds(sent, saved.blocks)
      if (this.editCount === sentCount) {
        this.clearDraft()
        this.set({ save: 'saved' })
      } else {
        this.writeDraft(this.state.blocks)
      }
      this.onSaved?.(this.pageId, saved.preview)
    } catch (err) {
      this.handleFailure(err)
    }
  }

  /** The server renames a block only if its id was already taken elsewhere. */
  private adoptIds(sent: Block[], saved: Block[]) {
    const renamed = new Map(sent.map((b, i) => [b.id, saved[i]?.id ?? b.id] as const).filter(([a, b]) => a !== b))
    if (renamed.size) this.set({ blocks: this.state.blocks.map((b) => ({ ...b, id: renamed.get(b.id) ?? b.id })) })
  }

  private handleFailure(err: unknown) {
    if (err instanceof ApiError && err.code === 'page_conflict') {
      const current = err.data.current as { blocks: Block[]; revision: number }
      const theirs = strip(current.blocks)
      const [base, revision] = [this.base, this.revision]
      this.revision = current.revision
      if (sameBlocks(theirs, this.state.blocks)) {
        // An earlier save arrived but its answer was lost.
        this.base = theirs
        this.savedCount = this.editCount
        this.clearDraft()
        return this.set({ save: 'saved', conflict: undefined })
      }
      const merged = mergeBlocks(base, this.state.blocks, theirs)
      this.base = theirs
      if (merged) {
        this.editCount++
        this.writeDraft(merged)
        this.forgetHistory()
        this.set({ blocks: merged, save: 'unsaved' })
        return
      }
      this.origin = { base, revision }
      noteText(this.draftId, { code: 'page_conflict', message: 'The page was also changed somewhere else.' })
      return this.set({ save: 'conflict', conflict: { blocks: withContent(theirs), revision: current.revision } })
    }
    const temporary = err instanceof ApiError && err.temporary
    const offline = err instanceof ApiError && err.status === 0
    const gone = err instanceof ApiError && err.status === 404
    if (gone) noteText(this.draftId, { code: 'gone', message: GONE })
    this.set({
      save: offline ? 'offline' : 'error',
      saveError: gone ? GONE : errorMessage(err),
    })
    if (temporary) this.schedule(RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)])
  }

  retry = () => {
    this.failures = 0
    return this.flush()
  }

  /**
   * Ends a conflict. Neither version is lost: the one not chosen goes into the page's history.
   */
  resolveConflict = async (keep: 'mine' | 'theirs') => {
    const { conflict, blocks } = this.state
    if (!conflict || this.inFlight) return
    if (keep === 'mine') {
      this.revision = conflict.revision
      this.origin = null
      this.set({ conflict: undefined })
      this.inFlight = this.save(false, { replaceConflict: true }).finally(() => (this.inFlight = null))
      await this.inFlight
      if (this.hasUnsaved && this.state.save === 'saving') this.schedule(0)
      return
    }
    await api.revisions.create(this.pageId, { summary: 'Your version from a conflict', blocks: strip(blocks) })
    this.clearDraft()
    this.accept(conflict)
  }

  /** Takes in a version the server has just produced, such as a restored one. */
  replace(next: { blocks: Block[]; revision: number }) {
    clearTimeout(this.timer)
    this.clearDraft()
    this.accept(next)
  }

  /** Adds to the end, for something that is not the editor. Saves at once, because this tab may be in the background. */
  append(added: Block[]) {
    if (this.state.status !== 'ready' || !added.length) return
    const { blocks } = this.state
    const last = blocks[blocks.length - 1]
    const kept = last?.type === 'paragraph' && !last.content.trim() ? blocks.slice(0, -1) : blocks
    this.edit([...kept, ...added])
    void this.flush()
  }
  /** A task on this page was ticked somewhere else in the app while there was no connection. The change itself is sent from there. */
  tick(id: string, checked: boolean) {
    const tick = (list: Block[]) => list.map((b) => (b.id === id ? { ...b, properties: { ...b.properties, checked } } : b))
    if (this.hasUnsaved) return this.edit(tick(this.state.blocks))
    this.set({ blocks: tick(this.state.blocks) })
  }
  /** Takes back what was added, as far as it is still there. */
  withdraw(ids: string[]) {
    const gone = new Set(ids)
    this.edit(withContent(this.state.blocks.filter((b) => !gone.has(b.id))))
    void this.flush()
  }

  /** Picks up changes made elsewhere in the app. Unsaved typing is left alone and merges on its next save. */
  refresh() {
    if (this.state.status === 'ready' && !this.hasUnsaved) void this.load()
  }

  /** Asks whether someone else has changed the page. Unsaved typing is merged when it is saved. */
  async sync() {
    if (this.state.status !== 'ready' || this.hasUnsaved || this.inFlight || this.loading) return
    const since = this.revision
    const edits = this.editCount
    const now = await api.pages.changes(this.pageId, since).catch(() => null)
    if (!now || this.revision !== since || this.editCount !== edits || this.inFlight) return
    this.onTitle?.(this.pageId, now.title)
    if (now.blocks) this.accept({ blocks: now.blocks, revision: now.revision })
  }

  dispose() {
    clearTimeout(this.timer)
    letGo(this.draftId)
  }
  discard() {
    this.dispose()
    this.clearDraft()
    this.savedCount = this.editCount
  }

  private writeDraft(blocks: Block[]) {
    // When storage is full or blocked, the server save still runs.
    void keepText({ pageId: this.pageId, blocks: strip(blocks), base: this.origin ? this.origin.base : this.base, baseRevision: this.origin ? this.origin.revision : this.revision }, this.draftId).catch(() => {})
  }
  private clearDraft() {
    dropText(this.draftId)
  }
}

/** Every page that is open or still saving. */
class DocumentRegistry {
  private documents = new Map<string, PageDocument>()
  onSaved?: (pageId: string, preview: string) => void
  onTitle?: (pageId: string, title: string) => void

  open(pageId: string): PageDocument {
    let doc = this.documents.get(pageId)
    if (!doc) {
      doc = new PageDocument(pageId)
      doc.onSaved = (id, preview) => this.onSaved?.(id, preview)
      doc.onTitle = (id, title) => this.onTitle?.(id, title)
      this.documents.set(pageId, doc)
      void doc.load()
    }
    return doc
  }

  /** Called when the editor closes. The document stays until its text is safely stored. */
  async release(doc: PageDocument) {
    await doc.flush()
    if (doc.isOpen || doc.hasUnsaved) return
    doc.dispose()
    if (this.documents.get(doc.pageId) === doc) this.documents.delete(doc.pageId)
  }

  /** Saves text from an earlier visit without showing the page. A conflict keeps it until the page is opened. */
  async settle(pageId: string) {
    const doc = this.open(pageId)
    await doc.load()
    await this.release(doc)
  }

  peek = (pageId: string) => this.documents.get(pageId)
  get hasUnsaved() {
    return [...this.documents.values()].some((d) => d.hasUnsaved)
  }
  flushAll = (options?: { closing?: boolean }) => Promise.all([...this.documents.values()].map((d) => d.flush(options)))
  retryAll = () => Promise.all([...this.documents.values()].filter((d) => d.hasUnsaved).map((d) => d.retry()))

  /** Forgets every page and its unsaved copy, after the user has deleted their data. */
  discardAll() {
    for (const doc of this.documents.values()) doc.discard()
    this.clear()
  }

  clear() {
    for (const doc of this.documents.values()) doc.dispose()
    this.documents.clear()
  }
}

export const documents = new DocumentRegistry()

/** Saves when the tab is hidden or closed, retries when the network returns, and warns before losing text. */
export function guardUnsavedText(): () => void {
  // First written down, which can't fail for lack of time, then sent, which can.
  const leave = (gone: boolean) => {
    writeDown({ gone })
    void documents.flushAll({ closing: true })
  }
  const onHide = () => (document.visibilityState === 'hidden' ? leave(false) : carryOn())
  const onPageHide = () => leave(true)
  const onOnline = () => void documents.retryAll()
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (documents.hasUnsaved) e.preventDefault()
  }
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('pageshow', carryOn)
  window.addEventListener('online', onOnline)
  window.addEventListener('beforeunload', onBeforeUnload)
  return () => {
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('pageshow', carryOn)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('beforeunload', onBeforeUnload)
  }
}

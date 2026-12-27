import { api, calls } from '../lib/api'
import { ApiError, errorMessage } from '../lib/http'
import { closeOutbox, onSync, openOutbox, rememberAccount, sync, write } from '../offline/outbox'
import { newBlock } from '../editor/blocks'
import { currentRoute, navigate, pagePath } from '../lib/router'
import type {
  DashboardLayout, Deadline, InterfaceSettings, Mode, ModeInfo, Notification, Page, Recipe, SharedMode, SharedPage, SidebarSection, Task, User, Workspace,
} from '../lib/types'
import { documents } from '../editor/pageDocument'
import { connectionsStore } from './connections'
import { clearHolidays } from './holidays'
import { createStore, toast, toastError, useStore } from './feedback'
import { pulse } from './ui'

/** Everything loaded about the signed-in user's workspace, and the actions that change it. */
export interface WorkspaceState {
  status: 'loading' | 'ready' | 'error'
  error?: string
  user: User
  workspace: Workspace
  settings: InterfaceSettings
  pages: Page[]
  tasks: Task[]
  deadlines: Deadline[]
  recipes: Recipe[]
  modes: ModeInfo[]
  /** Pages other people shared with this user. */
  shared: SharedPage[]
  /** Whole modes other people shared with this user. */
  sharedModes: SharedMode[]
  /** Newest first. */
  notifications: Notification[]
}

const empty = { status: 'loading', pages: [], tasks: [], deadlines: [], recipes: [], modes: [], shared: [], sharedModes: [], notifications: [] } as unknown as WorkspaceState

export const workspaceStore = createStore<WorkspaceState>(empty)
export const useWorkspace = () => useStore(workspaceStore)
const get = workspaceStore.get

/** Goes up each time a rename has been stored, along with the links to that page. Lists of links load again then. */
const renamesStore = createStore(0)
export const useStoredRenames = () => useStore(renamesStore)

const patch = (changes: Partial<WorkspaceState>) => workspaceStore.set((s) => ({ ...s, ...changes }))

documents.onSaved = (pageId, preview) => {
  if (get().shared.some((p) => p.id === pageId)) return patch({ shared: get().shared.map((p) => (p.id === pageId ? { ...p, content: preview, updated_at: new Date().toISOString() } : p)) })
  patch({ pages: get().pages.map((p) => (p.id === pageId ? { ...p, content: preview, updated_at: new Date().toISOString() } : p)) })
  scheduleTaskRefresh()
}

/** Waits between tries when the server or its database is briefly away, for example while waking up. */
const RETRY_MS = [500, 1500, 4000]

async function bootstrap() {
  for (const wait of RETRY_MS) {
    try {
      return await api.bootstrap()
    } catch (err) {
      if (!(err instanceof ApiError && err.temporary)) throw err
      await new Promise((r) => setTimeout(r, wait))
    }
  }
  return api.bootstrap()
}

export async function loadWorkspace() {
  patch({ status: 'loading', error: undefined })
  try {
    const { user, workspace, settings, pages, tasks, deadlines, recipes, modes, shared, sharedModes, notifications } = await bootstrap()
    await openOutbox(user.id)
    rememberAccount({ userId: user.id, name: user.name || user.email, mode: settings.active_mode })
    workspaceStore.set({ status: 'ready', user, workspace, settings, pages, tasks, deadlines, recipes, modes, shared, sharedModes, notifications })
    announceInvites(notifications)
    watchForNews()
    // What was made on this device without a connection, now or on an earlier day.
    void sync()
  } catch (err) {
    patch({ status: 'error', error: errorMessage(err) })
  }
}

export function clearWorkspace() {
  clearInterval(newsTimer)
  announced.clear()
  connectionsStore.set(null)
  clearHolidays()
  documents.clear()
  closeOutbox()
  workspaceStore.set(empty)
}

// Refreshing. The newest request for each kind wins, so a slow old answer cannot replace a newer one.
const loaders = {
  pages: () => api.pages.list(),
  tasks: () => api.tasks.list(),
  deadlines: () => api.deadlines.list(),
  recipes: () => api.recipes.list(),
  shared: () => api.sharing.withMe(),
  notifications: () => api.notifications.list(),
}
type Kind = keyof typeof loaders
const latest: Partial<Record<Kind, number>> = {}

export async function refresh(...kinds: Kind[]) {
  await Promise.all(
    kinds.map(async (kind) => {
      const turn = (latest[kind] = (latest[kind] ?? 0) + 1)
      try {
        const result = await loaders[kind]()
        if (latest[kind] === turn && get().status === 'ready') patch(result as Partial<WorkspaceState>)
      } catch {
        // What is on screen stays; the action that led here has already reported any problem.
      }
    })
  )
}

// News. Asked for once a minute, only while someone is looking and has touched the app lately, so an open tab left alone costs nothing.
const NEWS_MS = 60_000
const IDLE_MS = 5 * 60_000
let newsTimer: ReturnType<typeof setInterval> | undefined
let lastNews = 0
let lastTouch = 0
const ANNOUNCED = 'orbyt:announced'
/** Kept for the visit, so that a reload doesn’t say it all again. */
const announced = new Set<string>((() => { try { return (sessionStorage.getItem(ANNOUNCED) ?? '').split(',') } catch { return [] } })())

/** Says so when someone has shared a page, once for each invitation. */
function announceInvites(notifications: Notification[]) {
  const fresh = notifications.filter((n) => (n.kind === 'invite' || n.kind === 'mode_invite') && !n.read_at && !announced.has(n.id))
  if (!fresh.length) return
  for (const n of fresh) announced.add(n.id)
  try { sessionStorage.setItem(ANNOUNCED, [...announced].join()) } catch { /* It may be said twice. */ }
  // Shared shows them already.
  if (window.location.pathname === '/shared') return
  if (fresh.length === 1) {
    const [n] = fresh
    toast(`${n.data.person} shared ${n.kind === 'mode_invite' ? `the ${n.data.title} mode` : `“${n.data.title}”`} with you`, { action: { label: 'Open', run: () => navigate(n.kind === 'mode_invite' ? '/shared' : pagePath(n.data.page_id!)) } })
  } else if (fresh.length) toast(`You have ${fresh.length} new invitations`, { action: { label: 'See them', run: () => navigate('/shared') } })
}
export async function checkNews() {
  lastNews = Date.now()
  const known = new Set(get().notifications.map((n) => n.id))
  await refresh('notifications')
  const fresh = get().notifications.filter((n) => !known.has(n.id))
  // The list of pages first, so the page is there when the message is pressed.
  if (fresh.some((n) => n.kind === 'invite' || n.kind === 'mode_invite')) await refresh('shared')
  announceInvites(fresh)
}
function watchForNews() {
  lastNews = lastTouch = Date.now()
  clearInterval(newsTimer)
  newsTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastTouch < IDLE_MS) void checkNews()
  }, NEWS_MS)
}
/** Someone who comes back should not wait for the next minute. */
const onReturn = () => {
  lastTouch = Date.now()
  if (get().status === 'ready' && document.visibilityState === 'visible' && Date.now() - lastNews > NEWS_MS / 2) void checkNews()
}
document.addEventListener('visibilitychange', onReturn)
for (const kind of ['pointerdown', 'keydown'] as const) window.addEventListener(kind, () => { if (Date.now() - lastTouch > IDLE_MS) onReturn(); else lastTouch = Date.now() }, { passive: true, capture: true })

onSync({
  async done() {
    if (get().status !== 'ready') return
    await documents.retryAll()
    for (const page of get().pages) documents.peek(page.id)?.refresh()
    await refresh('pages', 'tasks', 'deadlines')
  },
  settleText: (pageId) => documents.settle(pageId),
})

let taskTimer: ReturnType<typeof setTimeout> | undefined
function scheduleTaskRefresh() {
  clearTimeout(taskTimer)
  taskTimer = setTimeout(() => void refresh('tasks'), 400)
}

/** Shows a change at once and puts things back if the server refuses it. */
async function optimistic<T>(changes: Partial<WorkspaceState>, work: () => Promise<T>): Promise<T | null> {
  const before = get()
  patch(changes)
  try {
    return await work()
  } catch (err) {
    const undo = Object.fromEntries(Object.keys(changes).map((k) => [k, before[k as keyof WorkspaceState]]))
    patch(undo as Partial<WorkspaceState>)
    toastError(errorMessage(err))
    return null
  }
}

/** Someone else can rename a shared page while it is open here. */
documents.onTitle = (pageId, title) => {
  const rename = <T extends { id: string; title: string }>(list: T[]) => (list.some((p) => p.id === pageId && p.title !== title) ? list.map((p) => (p.id === pageId ? { ...p, title } : p)) : list)
  const { pages, shared } = get()
  const next = { pages: rename(pages), shared: rename(shared) }
  if (next.pages !== pages || next.shared !== shared) patch(next)
}

const replacePage = (page: Page) => patch({ pages: get().pages.map((p) => (p.id === page.id ? { ...p, ...page } : p)) })

export const dashboardFor = (settings: InterfaceSettings, mode: Mode): DashboardLayout =>
  settings.mode_preferences[mode]?.dashboard_layout ?? settings.dashboard_layout

const taskOn = (page: Page, block: Pick<Task, 'id' | 'content' | 'properties'>): Task => ({
  id: block.id, page_id: page.id, content: block.content, properties: block.properties, page_title: page.title, page_icon: page.icon, page_mode: page.mode, updated_at: new Date().toISOString(),
})
const describe = (changes: Partial<Page>, before?: Page) =>
  changes.title !== undefined ? `Rename “${before?.title ?? 'page'}” to “${changes.title}”` : changes.mode !== undefined ? `Move “${before?.title ?? 'page'}” to ${changes.mode}` : `Change “${before?.title ?? 'page'}”`

export const actions = {
  async setMode(mode: Mode) {
    const { settings } = get()
    if (settings.active_mode === mode) return
    await optimistic({ settings: { ...settings, active_mode: mode } }, () => write({ ...calls.setMode(mode), label: `Switch to ${mode}`, about: [] }))
    if (get().settings.active_mode === mode) rememberAccount({ userId: get().user.id, name: get().user.name || get().user.email, mode })
  },

  // Modes. These throw, so that a form can show what is wrong next to the field.
  async createMode(mode: ModeInfo, { open = true } = {}) {
    const { modes } = await api.modes.create(mode)
    patch({ modes })
    if (open) await actions.setMode(modes.find((m) => m.name.toLowerCase() === mode.name.trim().replace(/\s+/g, ' ').toLowerCase())?.name ?? get().settings.active_mode)
  },
  async updateMode(name: Mode, changes: Partial<ModeInfo>) {
    patch(await api.modes.update(name, changes))
    if (changes.name && changes.name !== name) await refresh('pages', 'tasks', 'deadlines', 'recipes')
  },
  async deleteMode(name: Mode) {
    patch(await api.modes.remove(name))
    await refresh('pages', 'tasks', 'deadlines', 'recipes')
    toast(`Deleted ${name}. Everything in it is now in Personal.`)
  },
  async orderModes(modes: ModeInfo[]) {
    await optimistic({ modes }, () => api.modes.order(modes.map((m) => m.name)))
  },

  // Sharing
  setPageShared: (id: string, changes: Pick<Page, 'shared' | 'linked'>) => patch({ pages: get().pages.map((p) => (p.id === id ? { ...p, ...changes } : p)) }),
  setModeShared: (name: Mode, shared: boolean) => patch({ modes: get().modes.map((m) => (m.name === name ? { ...m, shared } : m)) }),
  /** Opening a page answers its invitation, and the one to the mode it came with. */
  sawSharedPage(id: string) {
    const from = get().shared.find((p) => p.id === id)?.mode_share_id
    if (from) {
      if (get().sharedModes.some((m) => m.id === from && m.unopened)) patch({ sharedModes: get().sharedModes.map((m) => (m.id === from ? { ...m, unopened: false } : m)) })
      const invited = get().notifications.filter((n) => !n.read_at && n.data.share_id === from).map((n) => n.id)
      if (invited.length) void actions.readNotifications(invited)
    }
    if (get().shared.some((p) => p.id === id && p.unopened)) patch({ shared: get().shared.map((p) => (p.id === id ? { ...p, unopened: false } : p)) })
    const about = get().notifications.filter((n) => !n.read_at && n.kind === 'invite' && n.data.page_id === id).map((n) => n.id)
    if (about.length) void actions.readNotifications(about)
  },
  async updateSharedPage(id: string, changes: { title?: string; icon?: string }) {
    const shared = get().shared.map((p) => (p.id === id ? { ...p, ...changes } : p))
    return Boolean(await optimistic({ shared }, () => api.pages.update(id, changes)))
  },
  async leaveSharedPage(page: SharedPage) {
    await documents.peek(page.id)?.flush()
    const shared = get().shared.filter((p) => p.id !== page.id)
    if (await optimistic({ shared }, () => api.sharing.leave(page.id))) {
      navigate('/shared', { replace: true })
      toast(`“${page.title}” is off your list`)
    }
  },

  /** Adds a page to someone else’s mode, for those who may. */
  async createSharedPage(mode: SharedMode, parentId: string | null = null) {
    try {
      const { page } = await api.pages.create({ id: crypto.randomUUID(), title: 'Untitled', mode_share_id: mode.id, parent_page_id: parentId })
      await refresh('shared')
      navigate(pagePath(page.id))
    } catch (err) {
      toastError(errorMessage(err))
    }
  },
  async leaveSharedMode(mode: SharedMode) {
    await documents.flushAll()
    const { shared, sharedModes } = get()
    if (await optimistic({ shared: shared.filter((p) => p.mode_share_id !== mode.id), sharedModes: sharedModes.filter((m) => m.id !== mode.id) }, () => api.sharing.leaveMode(mode.id))) {
      navigate('/shared', { replace: true })
      toast(`${mode.name} is off your list`)
      // A page may also have been shared by itself.
      void refresh('shared')
    }
  },

  // Notifications
  async readNotifications(ids?: string[]) {
    const now = new Date().toISOString()
    const notifications = get().notifications.map((n) => (n.read_at || (ids && !ids.includes(n.id)) ? n : { ...n, read_at: now }))
    await optimistic({ notifications }, () => api.notifications.read(ids))
  },
  async clearNotifications() {
    await optimistic({ notifications: get().notifications.filter((n) => !n.read_at) }, () => api.notifications.clear())
  },

  // Pages
  async createPage(input: Parameters<typeof api.pages.create>[0], { open = true } = {}): Promise<Page> {
    const blocks = (input.initialBlocks ?? []).map((b) => ({ ...b, id: crypto.randomUUID() }))
    const id = crypto.randomUUID()
    const title = input.title.trim() || 'Untitled'
    const answer = await write<{ page: Page }>({
      ...calls.createPage({ id, ...input, initialBlocks: blocks }), label: `New page “${title}”`,
      about: [id, ...(input.parent_page_id ? [input.parent_page_id] : [])], makes: { pageId: id, blocks: blocks.length ? blocks : [newBlock()] },
    })
    const now = new Date().toISOString()
    const page: Page = answer?.page ?? {
      id, title, content: blocks.map((b) => b.content).join(' ').slice(0, 200), icon: input.icon ?? '📄', mode: input.mode ?? 'Personal', parent_page_id: input.parent_page_id ?? null,
      pinned: false, revision: 0, created_at: now, updated_at: now,
    }
    patch({ pages: [...get().pages.filter((p) => p.id !== page.id), page] })
    if (answer) { if (blocks.some((b) => b.type === 'checklist')) void refresh('tasks') }
    else patch({ tasks: [...blocks.filter((b) => b.type === 'checklist' && b.content.trim()).map((b) => taskOn(page, b)), ...get().tasks] })
    if (open) {
      void actions.setMode(page.mode)
      navigate(pagePath(page.id))
    }
    return page
  },
  async updatePage(id: string, changes: Partial<Pick<Page, 'title' | 'icon' | 'mode' | 'parent_page_id'>>) {
    const pages = get().pages.map((p) => (p.id === id ? { ...p, ...changes } : p))
    const before = get().pages.find((p) => p.id === id)
    const base = before && Object.fromEntries(Object.keys(changes).map((k) => [k, before[k as keyof typeof changes]]))
    const outcome = await optimistic({ pages }, async () => ({ result: await write<{ page: Page; alsoMoved?: string[] }>({ ...calls.updatePage(id, changes), base, label: describe(changes, before), about: [id] }) }))
    if (!outcome) return false
    const { result } = outcome
    if (!result) return true
    replacePage(result.page)
    const moved = new Set(result.alsoMoved)
    if (moved.size) patch({ pages: get().pages.map((p) => (moved.has(p.id) ? { ...p, mode: result.page.mode } : p)) })
    if (changes.mode !== undefined) void refresh('tasks')
    if (changes.title !== undefined) {
      // Links to this page elsewhere were rewritten too.
      renamesStore.set((n) => n + 1)
      for (const page of get().pages) documents.peek(page.id)?.refresh()
      void refresh('tasks')
    }
    return true
  },
  async togglePin(page: Page) {
    const pages = get().pages.map((p) => (p.id === page.id ? { ...p, pinned: !page.pinned } : p))
    await optimistic({ pages }, () => write({ ...calls.pin(page.id, !page.pinned), label: `${page.pinned ? 'Unpin' : 'Pin'} “${page.title}”`, about: [page.id] }))
  },
  async trashPage(page: Page) {
    try {
      await documents.peek(page.id)?.flush()
      const { deletedIds } = await api.pages.trash(page.id)
      const gone = new Set(deletedIds)
      const route = currentRoute()
      if (route.name === 'page' && gone.has(route.id)) navigate('/pages', { replace: true })
      patch({ pages: get().pages.filter((p) => !gone.has(p.id)), tasks: get().tasks.filter((t) => !gone.has(t.page_id)) })
      const extra = deletedIds.length - 1
      toast(`Moved “${page.title}”${extra ? ` and ${extra} sub-page${extra === 1 ? '' : 's'}` : ''} to the trash`, {
        action: { label: 'Undo', run: () => void actions.restorePage(page.id) },
      })
      return true
    } catch (err) {
      toastError(errorMessage(err))
      return false
    }
  },
  async restorePage(id: string) {
    try {
      const { pages } = await api.trash.restore(id)
      const ids = new Set(pages.map((p) => p.id))
      patch({ pages: [...get().pages.filter((p) => !ids.has(p.id)), ...pages] })
      void refresh('tasks')
      toast(`Restored “${pages.find((p) => p.id === id)?.title ?? 'page'}”`)
      return true
    } catch (err) {
      toastError(errorMessage(err))
      return false
    }
  },

  // Tasks
  async toggleTask(task: Task) {
    const checked = !task.properties.checked
    const tasks = get().tasks.map((t) => (t.id === task.id ? { ...t, properties: { ...t.properties, checked } } : t))
    if (checked) pulse(!tasks.some((t) => t.page_mode === task.page_mode && !t.properties.checked))
    // An unsaved edit to the same page must reach the server first.
    const doc = documents.peek(task.page_id)
    await doc?.flush()
    const done = await optimistic({ tasks }, async () => ({ sent: await write({ ...calls.toggleTask(task.id, checked), label: `${checked ? 'Tick' : 'Untick'} “${task.content.slice(0, 60)}”`, about: [task.id, task.page_id] }) }))
    if (done?.sent) doc?.refresh()
    // An open page can’t ask for the change until there is a connection, so it is told.
    else if (done) doc?.tick(task.id, checked)
    else void refresh('tasks')
  },
  async addTask(pageId: string, content: string) {
    const doc = documents.peek(pageId)
    await doc?.flush()
    const page = get().pages.find((p) => p.id === pageId)
    const block = newBlock('checklist', content, { checked: false })
    // Text that is still waiting on an open page takes the task along.
    if (doc?.hasUnsaved) doc.append([block])
    else {
      const sent = await write({ ...calls.addTask(pageId, block.id, content), label: `New task “${content.slice(0, 60)}”`, about: [pageId, block.id] })
      if (sent) {
        doc?.refresh()
        await refresh('tasks')
      }
    }
    if (page && !get().tasks.some((t) => t.id === block.id)) patch({ tasks: [taskOn(page, block), ...get().tasks] })
    toast(`Added to “${page?.title ?? 'page'}”`)
  },

  // Deadlines
  async saveDeadline(input: { title: string; due_date: string; mode: Mode }, id?: string) {
    const before = id ? get().deadlines.find((d) => d.id === id) : undefined
    const made = id ?? crypto.randomUUID()
    const answer = await write<{ deadline: Deadline }>({
      ...(id ? { ...calls.updateDeadline(id, input), base: before && { title: before.title, due_date: before.due_date, mode: before.mode } } : calls.createDeadline({ id: made, ...input })),
      label: `Deadline “${input.title}”`, about: [made],
    })
    const deadline: Deadline = answer?.deadline ?? { status: 'pending', ...before, id: made, ...input }
    const next = [...get().deadlines.filter((d) => d.id !== deadline.id), deadline]
    patch({ deadlines: next.sort((a, b) => a.due_date.localeCompare(b.due_date)) })
    return deadline
  },
  async toggleDeadline(deadline: Deadline) {
    const status: Deadline['status'] = deadline.status === 'pending' ? 'completed' : 'pending'
    const deadlines = get().deadlines.map((d) => (d.id === deadline.id ? { ...d, status } : d))
    if (status === 'completed') pulse(!deadlines.some((d) => d.mode === deadline.mode && d.status === 'pending'))
    await optimistic({ deadlines }, () => write({ ...calls.updateDeadline(deadline.id, { status }), base: { status: deadline.status }, label: `${status === 'completed' ? 'Finish' : 'Reopen'} “${deadline.title}”`, about: [deadline.id] }))
  },
  async deleteDeadline(deadline: Deadline) {
    const deadlines = get().deadlines.filter((d) => d.id !== deadline.id)
    const { title, due_date, mode, status } = deadline
    const done = await optimistic({ deadlines }, async () => ({ sent: await write({ ...calls.deleteDeadline(deadline.id), base: { title, due_date, mode, status }, label: `Delete “${title}”`, about: [deadline.id] }) }))
    if (done) {
      toast(`Deleted “${title}”`, { action: { label: 'Undo', run: () => void actions.saveDeadline({ title, due_date, mode }).catch((e) => toastError(errorMessage(e))) } })
    }
  },

  // Interface
  async saveDashboard(mode: Mode, layout: DashboardLayout) {
    const { settings } = get()
    const next = { ...settings, mode_preferences: { ...settings.mode_preferences, [mode]: { dashboard_layout: layout } } }
    await optimistic({ settings: next }, () => api.settings.saveDashboard(mode, layout))
  },
  async saveSidebar(sections: SidebarSection[]) {
    await optimistic({ settings: { ...get().settings, sidebar_preferences: { sections } } }, () => api.settings.saveSidebar(sections))
  },
  async resetInterface(target: 'dashboard' | 'sidebar', mode?: Mode) {
    try {
      const { settings } = await api.settings.reset(target, mode)
      patch({ settings })
      toast(target === 'dashboard' ? `${mode} home reset` : 'Sidebar reset', { action: { label: 'Undo', run: () => void actions.undoInterface() } })
    } catch (err) {
      toastError(errorMessage(err))
    }
  },
  async undoInterface() {
    try {
      patch({ settings: (await api.settings.undo()).settings })
      toast('Your previous setup is back')
    } catch (err) {
      toastError(errorMessage(err))
    }
  },

  async updateWorkspace(changes: { name?: string; timezone?: string; onboarded?: boolean }) {
    const { workspace } = await api.workspace.update(changes)
    patch({ workspace })
    if (changes.timezone) void refresh('recipes')
  },
  setUser: (user: User) => patch({ user }),

  // Recipes
  async runRecipe(recipe: Pick<Recipe, 'id' | 'name'>) {
    await documents.flushAll()
    const result = await api.recipes.run(recipe.id)
    const switched = result.stepResults.find((s) => s.actionId === 'mode:switch' && s.status === 'success')?.result as { activeMode?: Mode } | undefined
    if (switched?.activeMode) patch({ settings: { ...get().settings, active_mode: switched.activeMode } })
    for (const step of result.stepResults) if (step.result?.pageId) documents.peek(step.result.pageId)?.refresh()
    void refresh('pages', 'tasks', 'deadlines', 'recipes')
    return result
  },
  upsertRecipe: (recipe: Recipe) => {
    const rest = get().recipes
    patch({ recipes: rest.some((r) => r.id === recipe.id) ? rest.map((r) => (r.id === recipe.id ? { ...r, ...recipe } : r)) : [recipe, ...rest] })
  },
  removeRecipe: (id: string) => patch({ recipes: get().recipes.filter((r) => r.id !== id) }),
}

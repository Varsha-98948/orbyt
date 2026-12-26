import { api } from '../lib/api'
import { ApiError, errorMessage } from '../lib/http'
import { currentRoute, navigate, pagePath } from '../lib/router'
import type {
  Blueprint, DashboardLayout, Deadline, InterfaceSettings, Mode, Page, Recipe, SidebarSection, Task, User, Workspace,
} from '../lib/types'
import { documents } from '../editor/pageDocument'
import { createStore, toast, toastError, useStore } from './feedback'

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
  blueprints: Blueprint[]
}

const empty = { status: 'loading', pages: [], tasks: [], deadlines: [], recipes: [], blueprints: [] } as unknown as WorkspaceState

export const workspaceStore = createStore<WorkspaceState>(empty)
export const useWorkspace = () => useStore(workspaceStore)
const get = workspaceStore.get

/** Goes up each time a rename has been stored, along with the links to that page. Lists of links load again then. */
const renamesStore = createStore(0)
export const useStoredRenames = () => useStore(renamesStore)

const patch = (changes: Partial<WorkspaceState>) => workspaceStore.set((s) => ({ ...s, ...changes }))

documents.onSaved = (pageId, preview) => {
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
    const { user, workspace, settings, pages, tasks, deadlines, recipes, blueprints } = await bootstrap()
    documents.setUser(user.id)
    workspaceStore.set({ status: 'ready', user, workspace, settings, pages, tasks, deadlines, recipes, blueprints })
  } catch (err) {
    patch({ status: 'error', error: errorMessage(err) })
  }
}

export function clearWorkspace() {
  documents.clear()
  workspaceStore.set(empty)
}

// Refreshing. The newest request for each kind wins, so a slow old answer cannot replace a newer one.
const loaders = {
  pages: () => api.pages.list(),
  tasks: () => api.tasks.list(),
  deadlines: () => api.deadlines.list(),
  recipes: () => api.recipes.list(),
  blueprints: () => api.blueprints.list(),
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

const replacePage = (page: Page) => patch({ pages: get().pages.map((p) => (p.id === page.id ? { ...p, ...page } : p)) })

export const dashboardFor = (settings: InterfaceSettings, mode: Mode): DashboardLayout =>
  settings.mode_preferences[mode]?.dashboard_layout ?? settings.dashboard_layout

export const actions = {
  async setMode(mode: Mode) {
    const { settings } = get()
    if (settings.active_mode === mode) return
    await optimistic({ settings: { ...settings, active_mode: mode } }, () => api.settings.setMode(mode))
  },

  // Pages
  async createPage(input: Parameters<typeof api.pages.create>[0], { open = true } = {}): Promise<Page> {
    const { page } = await api.pages.create({ id: crypto.randomUUID(), ...input })
    patch({ pages: [...get().pages.filter((p) => p.id !== page.id), page] })
    if (input.initialBlocks?.some((b) => b.type === 'checklist')) void refresh('tasks')
    if (open) {
      void actions.setMode(page.mode)
      navigate(pagePath(page.id))
    }
    return page
  },
  async updatePage(id: string, changes: Partial<Pick<Page, 'title' | 'icon' | 'mode' | 'parent_page_id'>>) {
    const pages = get().pages.map((p) => (p.id === id ? { ...p, ...changes } : p))
    const result = await optimistic({ pages }, () => api.pages.update(id, changes))
    if (!result) return false
    replacePage(result.page)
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
    await optimistic({ pages }, () => api.pages.pin(page.id, !page.pinned))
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
    // An unsaved edit to the same page must reach the server first.
    const doc = documents.peek(task.page_id)
    await doc?.flush()
    const done = await optimistic({ tasks }, () => api.tasks.toggle(task.id, checked))
    if (done) doc?.refresh()
    else void refresh('tasks')
  },
  async addTask(pageId: string, content: string) {
    const doc = documents.peek(pageId)
    await doc?.flush()
    await api.pages.addTask(pageId, content)
    doc?.refresh()
    await refresh('tasks')
    toast(`Added to “${get().pages.find((p) => p.id === pageId)?.title ?? 'page'}”`)
  },

  // Deadlines
  async saveDeadline(input: { title: string; due_date: string; mode: Mode }, id?: string) {
    const { deadline } = id ? await api.deadlines.update(id, input) : await api.deadlines.create(input)
    const next = [...get().deadlines.filter((d) => d.id !== deadline.id), deadline]
    patch({ deadlines: next.sort((a, b) => a.due_date.localeCompare(b.due_date)) })
    return deadline
  },
  async toggleDeadline(deadline: Deadline) {
    const status: Deadline['status'] = deadline.status === 'pending' ? 'completed' : 'pending'
    const deadlines = get().deadlines.map((d) => (d.id === deadline.id ? { ...d, status } : d))
    await optimistic({ deadlines }, () => api.deadlines.update(deadline.id, { status }))
  },
  async deleteDeadline(deadline: Deadline) {
    const deadlines = get().deadlines.filter((d) => d.id !== deadline.id)
    const done = await optimistic({ deadlines }, () => api.deadlines.remove(deadline.id))
    if (done) {
      const { title, due_date, mode } = deadline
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

  // Recipes and blueprints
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
  upsertBlueprint: (blueprint: Blueprint) => patch({ blueprints: [blueprint, ...get().blueprints.filter((b) => b.id !== blueprint.id)] }),
  removeBlueprint: (id: string) => patch({ blueprints: get().blueprints.filter((b) => b.id !== id) }),
  applied(settings: InterfaceSettings, pages: Page[]) {
    patch({ settings, pages: [...get().pages, ...pages] })
    if (pages.length) void refresh('tasks')
  },
}

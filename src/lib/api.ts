import { request, type RequestOptions } from './http'
import type {
  Analytics, Backlink, Block, Blueprint, BlueprintConfig, BlueprintShare, Bootstrap, DashboardLayout, Deadline, InterfaceSettings, Interpretation, Mode, Page, PageGraph,
  PageLink, Recipe, RecipeDraft, RecipeRun, Revision, SearchResult, SidebarSection, StepResult, Task, TrashedPage, Workspace,
} from './types'

const get = <T>(path: string, options?: RequestOptions) => request<T>(`/api/workspace${path}`, options)
const send = <T>(method: string, path: string, body: unknown = {}, options?: RequestOptions) =>
  request<T>(`/api/workspace${path}`, { ...options, method, body })

export const api = {
  bootstrap: () => get<Bootstrap>(`/bootstrap?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`),

  workspace: {
    update: (changes: { name?: string; timezone?: string; onboarded?: boolean }) => send<{ workspace: Workspace }>('PATCH', '', changes),
    remove: (confirm: string) => send('DELETE', '', { confirm }),
    export: () => get<Record<string, unknown>>('/export'),
  },

  settings: {
    setMode: (active_mode: Mode) => send('PATCH', '/mode', { active_mode }),
    saveDashboard: (mode: Mode, dashboard_layout: DashboardLayout) =>
      send<{ settings: InterfaceSettings }>('PUT', '/interface', { mode, dashboard_layout }),
    saveSidebar: (sections: SidebarSection[]) =>
      send<{ settings: InterfaceSettings }>('PUT', '/interface', { sidebar_preferences: { sections } }),
    reset: (target: 'dashboard' | 'sidebar', mode?: Mode) => send<{ settings: InterfaceSettings }>('POST', '/interface/reset', { target, mode }),
    undo: () => send<{ settings: InterfaceSettings }>('POST', '/interface/undo'),
  },

  pages: {
    list: () => get<{ pages: Page[] }>('/pages'),
    create: (page: { id?: string; title: string; mode: Mode; icon?: string; parent_page_id?: string | null; initialBlocks?: Omit<Block, 'id'>[] }) =>
      send<{ page: Page }>('POST', '/pages', page),
    update: (id: string, changes: Partial<Pick<Page, 'title' | 'icon' | 'mode' | 'parent_page_id' | 'pinned'>>, options?: RequestOptions) =>
      send<{ page: Page }>('PATCH', `/pages/${id}`, changes, options),
    pin: (id: string, pinned: boolean) => send<{ page: Page }>('PATCH', `/pages/${id}/pin`, { pinned }),
    trash: (id: string) => send<{ deletedIds: string[] }>('DELETE', `/pages/${id}`),
    blocks: (id: string) => get<{ blocks: Block[]; revision: number }>(`/pages/${id}/blocks`),
    saveBlocks: (id: string, body: { base_revision: number; blocks: Block[]; replace_conflict?: boolean }, options?: RequestOptions) =>
      send<{ blocks: Block[]; revision: number; preview: string; savedAt: string }>('PUT', `/pages/${id}/blocks`, body, options),
    addTask: (id: string, content: string) =>
      send<{ blocks: Block[]; revision: number }>('POST', `/pages/${id}/tasks`, { id: crypto.randomUUID(), content }),
    backlinks: (id: string, signal?: AbortSignal) => get<{ backlinks: Backlink[] }>(`/pages/${id}/backlinks`, { signal }),
    graph: (signal?: AbortSignal) => get<PageGraph>('/graph', { signal }),
  },

  trash: {
    list: (signal?: AbortSignal) => get<{ pages: TrashedPage[] }>('/trash', { signal }),
    restore: (id: string) => send<{ pages: Page[] }>('POST', `/trash/${id}/restore`),
    remove: (id: string) => send('DELETE', `/trash/${id}`),
  },

  revisions: {
    list: (pageId: string, signal?: AbortSignal) => get<{ revisions: Revision[] }>(`/pages/${pageId}/revisions`, { signal }),
    get: (pageId: string, id: string, signal?: AbortSignal) => get<{ revision: Revision }>(`/pages/${pageId}/revisions/${id}`, { signal }),
    create: (pageId: string, body: { summary: string; blocks?: Block[] }) => send<{ revision: Revision }>('POST', `/pages/${pageId}/revisions`, body),
    restore: (pageId: string, id: string) => send<{ blocks: Block[]; revision: number }>('POST', `/pages/${pageId}/revisions/${id}/restore`),
  },

  links: {
    list: (pageId: string, signal?: AbortSignal) => get<{ links: PageLink[] }>(`/pages/${pageId}/links`, { signal }),
    create: (pageId: string, link: { title: string; url: string }) => send<{ link: PageLink }>('POST', `/pages/${pageId}/links`, link),
    update: (id: string, link: { title: string; url: string }) => send<{ link: PageLink }>('PATCH', `/links/${id}`, link),
    remove: (id: string) => send('DELETE', `/links/${id}`),
  },

  tasks: {
    list: () => get<{ tasks: Task[] }>('/tasks'),
    toggle: (id: string, checked: boolean) => send<{ task: { page_id: string } }>('PATCH', `/tasks/${id}`, { checked }),
  },

  deadlines: {
    list: () => get<{ deadlines: Deadline[] }>('/deadlines'),
    create: (d: { title: string; due_date: string; mode: Mode }) => send<{ deadline: Deadline }>('POST', '/deadlines', d),
    update: (id: string, changes: Partial<Omit<Deadline, 'id'>>) => send<{ deadline: Deadline }>('PATCH', `/deadlines/${id}`, changes),
    remove: (id: string) => send('DELETE', `/deadlines/${id}`),
  },

  recipes: {
    list: () => get<{ recipes: Recipe[] }>('/recipes'),
    create: (draft: RecipeDraft) => send<{ recipe: Recipe }>('POST', '/recipes', draft),
    update: (id: string, changes: Partial<RecipeDraft>) => send<{ recipe: Recipe }>('PATCH', `/recipes/${id}`, changes),
    duplicate: (id: string) => send<{ recipe: Recipe }>('POST', `/recipes/${id}/duplicate`),
    remove: (id: string) => send('DELETE', `/recipes/${id}`),
    run: (id: string) => send<{ run: RecipeRun; success: boolean; stopped: boolean; message?: string; stepResults: StepResult[] }>('POST', `/recipes/${id}/run`),
    runs: (signal?: AbortSignal) => get<{ runs: RecipeRun[] }>('/recipe-runs', { signal }),
  },

  blueprints: {
    list: () => get<{ blueprints: Blueprint[] }>('/blueprints'),
    get: (id: string, signal?: AbortSignal) => get<{ blueprint: Blueprint; shares: BlueprintShare[] }>(`/blueprints/${id}`, { signal }),
    create: (b: { name: string; description: string; target_mode: Mode; config?: unknown; content_page_ids?: string[] }) =>
      send<{ blueprint: Blueprint }>('POST', '/blueprints', b),
    update: (
      id: string,
      changes: { name?: string; description?: string; target_mode?: Mode; replace_setup?: boolean; content_page_ids?: string[]; base_version?: number }
    ) => send<{ blueprint: Blueprint }>('PATCH', `/blueprints/${id}`, changes),
    duplicate: (id: string) => send<{ blueprint: Blueprint }>('POST', `/blueprints/${id}/duplicate`),
    remove: (id: string) => send('DELETE', `/blueprints/${id}`),
    import: (file: unknown) => send<{ blueprint: Blueprint }>('POST', '/blueprints/import', file),
    apply: (id: string, options: { apply_sidebar: boolean; apply_content: boolean }) =>
      send<{ settings: InterfaceSettings; pages: Page[] }>('POST', `/blueprints/${id}/apply`, options),
    applySetup: (setup: { target_mode: Mode; config: BlueprintConfig; apply_sidebar: boolean }) =>
      send<{ settings: InterfaceSettings; pages: Page[] }>('POST', '/blueprints/apply', setup),
    share: (id: string, email: string, permission: 'view' | 'edit') =>
      send<{ share: BlueprintShare }>('POST', `/blueprints/${id}/shares`, { email, permission }),
    unshare: (id: string, shareId: string) => send('DELETE', `/blueprints/${id}/shares/${shareId}`),
  },

  search: (q: string, mode: Mode | 'all', signal?: AbortSignal) =>
    get<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}&mode=${mode}`, { signal }),
  analytics: (signal?: AbortSignal) => get<{ analytics: Analytics }>('/analytics', { signal }),
  interpret: (text: string, activeMode: Mode) => send<Interpretation>('POST', '/nlp/interpret', { text, activeMode }),
}

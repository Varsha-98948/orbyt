import { request, type RequestOptions } from './http'
import type {
  Analytics, Backlink, Block, Bootstrap, Connection, ConnectionKind, DashboardLayout, Deadline, Holidays, InterfaceSettings, Interpretation, LinkedPage, Mode, ModeInfo, Notification, Page, PageGraph,
  PageLink, PagePerson, Recipe, RecipeDraft, RecipeRun, Revision, SearchResult, SharedMode, SharedPage, SidebarSection, StepResult, Task, TrashedPage, Workspace,
} from './types'

const get = <T>(path: string, options?: RequestOptions) => request<T>(`/api/workspace${path}`, options)
const send = <T>(method: string, path: string, body: unknown = {}, options?: RequestOptions) =>
  request<T>(`/api/workspace${path}`, { ...options, method, body })

export type Shareable = { pageId: string } | { mode: Mode }
const shareOf = (thing: Shareable) => ('mode' in thing ? `/modes/${encodeURIComponent(thing.mode)}` : `/pages/${thing.pageId}`)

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
    create: (page: { id?: string; title: string; mode?: Mode; mode_share_id?: string; icon?: string; parent_page_id?: string | null; initialBlocks?: Omit<Block, 'id'>[] }) =>
      send<{ page: Page }>('POST', '/pages', page),
    update: (id: string, changes: Partial<Pick<Page, 'title' | 'icon' | 'mode' | 'parent_page_id' | 'pinned'>>, options?: RequestOptions) =>
      send<{ page: Page; alsoMoved?: string[] }>('PATCH', `/pages/${id}`, changes, options),
    pin: (id: string, pinned: boolean) => send<{ page: Page }>('PATCH', `/pages/${id}/pin`, { pinned }),
    trash: (id: string) => send<{ deletedIds: string[] }>('DELETE', `/pages/${id}`),
    blocks: (id: string) => get<{ blocks: Block[]; revision: number; title: string }>(`/pages/${id}/blocks`),
    /** Without blocks when nothing has changed since that version. */
    changes: (id: string, since: number) => get<{ blocks?: Block[]; revision: number; title: string }>(`/pages/${id}/blocks?since=${since}`),
    saveBlocks: (id: string, body: { base_revision: number; blocks: Block[]; replace_conflict?: boolean }, options?: RequestOptions) =>
      send<{ blocks: Block[]; revision: number; preview: string; savedAt: string }>('PUT', `/pages/${id}/blocks`, body, options),
    addTask: (id: string, content: string) =>
      send<{ blocks: Block[]; revision: number }>('POST', `/pages/${id}/tasks`, { id: crypto.randomUUID(), content }),
    backlinks: (id: string, signal?: AbortSignal) => get<{ backlinks: Backlink[] }>(`/pages/${id}/backlinks`, { signal }),
    graph: (signal?: AbortSignal) => get<PageGraph>('/graph', { signal }),
  },

  modes: {
    create: (mode: ModeInfo) => send<{ modes: ModeInfo[] }>('POST', '/modes', mode),
    update: (name: Mode, changes: Partial<ModeInfo>) => send<{ modes: ModeInfo[]; settings: InterfaceSettings }>('PATCH', `/modes/${encodeURIComponent(name)}`, changes),
    remove: (name: Mode) => send<{ modes: ModeInfo[]; settings: InterfaceSettings }>('DELETE', `/modes/${encodeURIComponent(name)}`),
    order: (order: Mode[]) => send<{ modes: ModeInfo[] }>('PUT', '/modes', { order }),
  },

  sharing: {
    withMe: () => get<{ shared: SharedPage[]; sharedModes: SharedMode[] }>('/shared'),
    leaveMode: (id: string) => send('DELETE', `/shared-modes/${id}`),
    /** Who can open a page, or a whole mode. */
    people: (thing: Shareable, signal?: AbortSignal) => get<{ token?: string | null; people: PagePerson[] }>(`${shareOf(thing)}/share`, { signal }),
    leave: (id: string) => send('DELETE', `/shared/${id}`),
    openLink: (id: string) => send<{ token: string }>('POST', `/pages/${id}/share/link`),
    closeLink: (id: string) => send('DELETE', `/pages/${id}/share/link`),
    invite: (thing: Shareable, email: string, role: PagePerson['role']) => send<{ people: PagePerson[] }>('POST', `${shareOf(thing)}/share/people`, { email, role }),
    remove: (thing: Shareable, personId: string) => send<{ people: PagePerson[] }>('DELETE', `${shareOf(thing)}/share/people/${personId}`),
    /** Works for anyone who has the link, signed in or not. */
    linked: (token: string, signal?: AbortSignal) => request<{ page: LinkedPage }>(`/api/shared/${encodeURIComponent(token)}`, { signal, anonymous: true }),
  },

  notifications: {
    list: () => get<{ notifications: Notification[] }>('/notifications'),
    /** All of them when no ids are given. */
    read: (ids?: string[]) => send('POST', '/notifications/read', ids ? { ids } : {}),
    /** Removes the ones that have been read. */
    clear: () => send('DELETE', '/notifications'),
  },

  holidays: (year: number, country?: string) => get<Holidays>(`/holidays?year=${year}${country ? `&country=${country}` : ''}`),
  connections: {
    list: (signal?: AbortSignal) => get<{ connections: Connection[]; calendar: string | null }>('/connections', { signal }),
    create: (connection: { kind: ConnectionKind; name: string; url: string }) => send<{ connection: Connection }>('POST', '/connections', connection),
    update: (id: string, changes: { name?: string; url?: string }) => send<{ connection: Connection }>('PATCH', `/connections/${id}`, changes),
    remove: (id: string) => send('DELETE', `/connections/${id}`),
    test: (id: string) => send<{ connections: Connection[] }>('POST', `/connections/${id}/test`),
    openCalendar: () => send<{ calendar: string }>('POST', '/calendar'),
    closeCalendar: () => send('DELETE', '/calendar'),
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
    /** A new address for other websites to call. The old one stops working. */
    newHook: (id: string) => send<{ hook_token: string }>('POST', `/recipes/${id}/hook`),
    run: (id: string) => send<{ run: RecipeRun; success: boolean; stopped: boolean; message?: string; stepResults: StepResult[] }>('POST', `/recipes/${id}/run`),
    runs: (signal?: AbortSignal) => get<{ runs: RecipeRun[] }>('/recipe-runs', { signal }),
  },

  search: (q: string, mode: Mode | 'all', signal?: AbortSignal) =>
    get<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(mode)}`, { signal }),
  analytics: (signal?: AbortSignal) => get<{ analytics: Analytics }>('/analytics', { signal }),
  interpret: (text: string, activeMode: Mode) => send<Interpretation>('POST', '/nlp/interpret', { text, activeMode }),
}

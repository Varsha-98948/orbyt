export interface UserProfile {
  id: string
  email: string
  name: string
}

export interface Workspace {
  id: string
  user_id: string
  name: string
  description?: string
  settings?: Record<string, unknown>
  created_at: string
  updated_at: string
}

export type OrbytMode = 'Work' | 'Personal' | 'Study' | 'Projects' | (string & {})

export interface WorkspacePage {
  id: string
  workspace_id: string
  parent_page_id?: string | null
  pinned?: boolean
  title: string
  content: string
  icon: string
  mode: OrbytMode
  created_at: string
  updated_at: string
}

export type BlockType =
  | 'paragraph'
  | 'heading'
  | 'bulleted_list'
  | 'numbered_list'
  | 'checklist'
  | 'code'

export interface BlockProperties {
  level?: 1 | 2 | 3
  checked?: boolean
  language?: string
  [key: string]: unknown
}

export interface PageBlock {
  id?: string
  page_id?: string
  type: BlockType
  content: string
  properties?: BlockProperties
  position: number
  created_at?: string
  updated_at?: string
}

export interface PageResourceLink {
  id: string
  page_id: string
  title: string
  url: string
  position: number
  created_at: string
  updated_at: string
}

export interface WorkspaceResponse {
  ok: boolean
  workspace?: Workspace
  user?: UserProfile
  error?: string
}

export interface PagesResponse {
  ok: boolean
  pages?: WorkspacePage[]
  page?: WorkspacePage
  deletedId?: string
  error?: string
}

export interface BlocksResponse {
  ok: boolean
  blocks?: PageBlock[]
  savedAt?: string
  error?: string
}

export interface LinksResponse {
  ok: boolean
  links?: PageResourceLink[]
  link?: PageResourceLink
  deletedId?: string
  error?: string
}

function getAuthHeaders(token?: string): HeadersInit {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  return headers
}

export async function fetchUserWorkspace(token?: string): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  return res.json()
}

export async function updateUserWorkspace(
  data: { name?: string; description?: string; settings?: Record<string, unknown> },
  token?: string
): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(data),
  })
  return res.json()
}

export async function fetchWorkspacePages(
  mode?: OrbytMode,
  token?: string
): Promise<WorkspacePage[]> {
  const url = mode ? `/api/workspace/pages?mode=${encodeURIComponent(mode)}` : '/api/workspace/pages'
  const res = await fetch(url, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: PagesResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch pages')
  }
  return data.pages || []
}

export async function createWorkspacePage(
  page: {
    title: string
    content?: string
    icon?: string
    mode: OrbytMode
    parent_page_id?: string | null
    initialBlocks?: Array<{ type: BlockType; content: string; properties?: BlockProperties }>
  },
  token?: string
): Promise<WorkspacePage> {
  const res = await fetch('/api/workspace/pages', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(page),
  })
  const data: PagesResponse = await res.json()
  if (!data.ok || !data.page) {
    throw new Error(data.error || 'Failed to create page')
  }
  return data.page
}

export async function updateWorkspacePage(
  id: string,
  updates: {
    title?: string
    content?: string
    icon?: string
    mode?: OrbytMode
    parent_page_id?: string | null
  },
  token?: string
): Promise<WorkspacePage> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const data: PagesResponse = await res.json()
  if (!data.ok || !data.page) {
    throw new Error(data.error || 'Failed to update page')
  }
  return data.page
}

export async function deleteWorkspacePage(id: string, token?: string): Promise<void> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: PagesResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete page')
  }
}

export async function fetchPageBlocks(pageId: string, token?: string): Promise<PageBlock[]> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(pageId)}/blocks`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: BlocksResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch blocks')
  }
  return data.blocks || []
}

export async function savePageBlocks(
  pageId: string,
  blocks: PageBlock[],
  token?: string
): Promise<{ blocks: PageBlock[]; savedAt: string }> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(pageId)}/blocks`, {
    method: 'PUT',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ blocks }),
  })
  const data: BlocksResponse = await res.json()
  if (!data.ok || !data.blocks) {
    throw new Error(data.error || 'Failed to save blocks')
  }
  return { blocks: data.blocks, savedAt: data.savedAt || new Date().toISOString() }
}

export async function fetchPageLinks(pageId: string, token?: string): Promise<PageResourceLink[]> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(pageId)}/links`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: LinksResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch resource links')
  }
  return data.links || []
}

export async function createPageLink(
  pageId: string,
  link: { title: string; url: string },
  token?: string
): Promise<PageResourceLink> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(pageId)}/links`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(link),
  })
  const data: LinksResponse = await res.json()
  if (!data.ok || !data.link) {
    throw new Error(data.error || 'Failed to create resource link')
  }
  return data.link
}

export async function updatePageLink(
  linkId: string,
  updates: { title?: string; url?: string },
  token?: string
): Promise<PageResourceLink> {
  const res = await fetch(`/api/workspace/links/${encodeURIComponent(linkId)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const data: LinksResponse = await res.json()
  if (!data.ok || !data.link) {
    throw new Error(data.error || 'Failed to update resource link')
  }
  return data.link
}

export async function deletePageLink(linkId: string, token?: string): Promise<void> {
  const res = await fetch(`/api/workspace/links/${encodeURIComponent(linkId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data: LinksResponse = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete resource link')
  }
}

export interface PageTreeNode {
  page: WorkspacePage
  children: PageTreeNode[]
  depth: number
}

/**
 * Builds a hierarchical tree structure from a flat list of pages.
 */
export function buildPageTree(pages: WorkspacePage[]): PageTreeNode[] {
  const pageMap = new Map<string, WorkspacePage>()
  const childrenMap = new Map<string, WorkspacePage[]>()

  for (const page of pages) {
    pageMap.set(page.id, page)
  }

  for (const page of pages) {
    const parentId = page.parent_page_id
    if (parentId && pageMap.has(parentId)) {
      const existing = childrenMap.get(parentId) || []
      existing.push(page)
      childrenMap.set(parentId, existing)
    }
  }

  function createNode(page: WorkspacePage, depth: number): PageTreeNode {
    const childPages = childrenMap.get(page.id) || []
    return {
      page,
      depth,
      children: childPages.map((child) => createNode(child, depth + 1)),
    }
  }

  const roots: PageTreeNode[] = []
  for (const page of pages) {
    if (!page.parent_page_id || !pageMap.has(page.parent_page_id)) {
      roots.push(createNode(page, 0))
    }
  }

  return roots
}

/**
 * Finds all descendant page IDs of a given page ID.
 */
export function getDescendantIds(pageId: string, pages: WorkspacePage[]): Set<string> {
  const descendants = new Set<string>()
  const queue = [pageId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    for (const p of pages) {
      if (p.parent_page_id === currentId && !descendants.has(p.id)) {
        descendants.add(p.id)
        queue.push(p.id)
      }
    }
  }

  return descendants
}

// ==========================================================================
// Phase 3: Personal Interface Builder Types & APIs
// ==========================================================================

export type WidgetType =
  | 'recent_pages'
  | 'pinned_pages'
  | 'tasks'
  | 'project_shortcuts'
  | 'deadlines'

export interface WidgetConfig {
  id: string
  type: WidgetType
  title: string
  enabled: boolean
  settings?: {
    limit?: number
    mode?: string
    showCompleted?: boolean
    [key: string]: unknown
  }
}

export interface SidebarSectionConfig {
  id: string
  label: string
  visible: boolean
  locked?: boolean
}

export interface DashboardLayout {
  widgets: WidgetConfig[]
}

export interface SidebarPreferences {
  sections: SidebarSectionConfig[]
}

export interface ModePreference {
  dashboard_layout?: DashboardLayout
  sidebar_preferences?: SidebarPreferences
}

export interface InterfaceSettings {
  id?: string
  workspace_id?: string
  user_id?: string
  active_mode?: OrbytMode
  dashboard_layout: DashboardLayout
  sidebar_preferences: SidebarPreferences
  custom_shortcuts?: Array<{ title: string; url: string; mode?: string }>
  mode_preferences?: Record<string, ModePreference>
  updated_at?: string
}

export interface WorkspaceTask {
  id: string
  page_id: string
  content: string
  properties: { checked?: boolean; [key: string]: unknown }
  position: number
  page_title: string
  page_icon: string
  page_mode: OrbytMode
  updated_at: string
}

export interface WorkspaceDeadline {
  id: string
  workspace_id: string
  title: string
  due_date: string
  mode: OrbytMode
  status: 'pending' | 'completed'
  created_at: string
  updated_at: string
}

export async function fetchInterfaceSettings(token?: string): Promise<InterfaceSettings> {
  const res = await fetch('/api/workspace/interface', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok || !data.settings) {
    throw new Error(data.error || 'Failed to fetch interface settings')
  }
  return data.settings
}

export async function updateActiveMode(
  active_mode: OrbytMode,
  token?: string
): Promise<{ ok: boolean; active_mode: OrbytMode }> {
  const res = await fetch('/api/workspace/mode', {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ active_mode }),
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to update active mode')
  }
  return data
}

export async function saveInterfaceSettings(
  settings: {
    active_mode?: OrbytMode
    mode?: OrbytMode
    dashboard_layout?: DashboardLayout
    sidebar_preferences?: SidebarPreferences
    custom_shortcuts?: unknown[]
    mode_preferences?: Record<string, ModePreference>
  },
  token?: string
): Promise<InterfaceSettings> {
  const res = await fetch('/api/workspace/interface', {
    method: 'PUT',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(settings),
  })
  const data = await res.json()
  if (!data.ok || !data.settings) {
    throw new Error(data.error || 'Failed to save interface settings')
  }
  return data.settings
}

export async function resetInterfaceSettings(
  mode?: OrbytMode,
  token?: string
): Promise<InterfaceSettings> {
  const res = await fetch('/api/workspace/interface/reset', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ mode }),
  })
  const data = await res.json()
  if (!data.ok || !data.settings) {
    throw new Error(data.error || 'Failed to reset interface settings')
  }
  return data.settings
}

export async function togglePagePinned(
  pageId: string,
  pinned?: boolean,
  token?: string
): Promise<WorkspacePage> {
  const res = await fetch(`/api/workspace/pages/${encodeURIComponent(pageId)}/pin`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ pinned }),
  })
  const data = await res.json()
  if (!data.ok || !data.page) {
    throw new Error(data.error || 'Failed to toggle page pinned status')
  }
  return data.page
}

export async function fetchWorkspaceTasks(token?: string): Promise<WorkspaceTask[]> {
  const res = await fetch('/api/workspace/tasks', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch workspace tasks')
  }
  return data.tasks || []
}

export async function toggleWorkspaceTask(
  taskId: string,
  checked: boolean,
  token?: string
): Promise<void> {
  const res = await fetch(`/api/workspace/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ checked }),
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to update task')
  }
}

export async function fetchWorkspaceDeadlines(token?: string): Promise<WorkspaceDeadline[]> {
  const res = await fetch('/api/workspace/deadlines', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch deadlines')
  }
  return data.deadlines || []
}

export async function createWorkspaceDeadline(
  data: { title: string; due_date: string; mode?: OrbytMode },
  token?: string
): Promise<WorkspaceDeadline> {
  const res = await fetch('/api/workspace/deadlines', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(data),
  })
  const dataRes = await res.json()
  if (!dataRes.ok || !dataRes.deadline) {
    throw new Error(dataRes.error || 'Failed to create deadline')
  }
  return dataRes.deadline
}

export async function updateWorkspaceDeadline(
  id: string,
  updates: { title?: string; due_date?: string; status?: string; mode?: OrbytMode },
  token?: string
): Promise<WorkspaceDeadline> {
  const res = await fetch(`/api/workspace/deadlines/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const dataRes = await res.json()
  if (!dataRes.ok || !dataRes.deadline) {
    throw new Error(dataRes.error || 'Failed to update deadline')
  }
  return dataRes.deadline
}

export async function deleteWorkspaceDeadline(id: string, token?: string): Promise<void> {
  const res = await fetch(`/api/workspace/deadlines/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const dataRes = await res.json()
  if (!dataRes.ok) {
    throw new Error(dataRes.error || 'Failed to delete deadline')
  }
}

// ============================================================================
// Phase 5: Global Search Types and API Client
// ============================================================================

export type SearchResultType = 'page' | 'content' | 'task' | 'deadline' | 'link'

export interface SearchResultItem {
  id: string
  rawId?: string
  type: SearchResultType
  title: string
  subtitle?: string
  snippet?: string
  mode: OrbytMode
  pageId?: string
  icon?: string
  url?: string
  checked?: boolean
  dueDate?: string
  status?: string
  updatedAt?: string
}

export async function searchWorkspace(
  query: string,
  options?: { mode?: OrbytMode | 'all'; signal?: AbortSignal },
  token?: string
): Promise<SearchResultItem[]> {
  if (!query || !query.trim()) {
    return []
  }
  const params = new URLSearchParams()
  params.set('q', query.trim())
  if (options?.mode && options.mode !== 'all') {
    params.set('mode', options.mode)
  }

  const res = await fetch(`/api/workspace/search?${params.toString()}`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
    signal: options?.signal,
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to search workspace')
  }
  return data.results || []
}

// ============================================================================
// Phase 6: Automation Recipes Types & API Client
// ============================================================================

export type RecipeTriggerType = 'manual' | 'scheduled'
export type RecipeFailurePolicy = 'stop' | 'continue'

export interface RecipeCondition {
  field: 'always' | 'mode' | 'page_count' | 'pending_deadlines' | 'day_of_week'
  operator: 'equals' | 'gt' | 'gte' | 'is'
  value?: string | number
}

export interface RecipeActionStep {
  action_id: string
  params: Record<string, unknown>
  continue_on_error?: boolean
}

export interface WorkspaceRecipe {
  id: string
  workspace_id: string
  user_id: string
  name: string
  description?: string
  mode: OrbytMode
  enabled: boolean
  trigger_type: RecipeTriggerType
  trigger_config?: Record<string, unknown>
  conditions: RecipeCondition[]
  actions: RecipeActionStep[]
  failure_policy: RecipeFailurePolicy
  created_at: string
  updated_at: string
  last_run_id?: string
  last_run_status?: 'running' | 'success' | 'failed' | 'stopped'
  last_run_started_at?: string
  last_run_finished_at?: string
  last_run_duration_ms?: number
  last_run_error?: string
}

export interface StepExecutionResult {
  stepIndex: number
  actionId: string
  status: 'success' | 'failed' | 'skipped'
  durationMs: number
  message?: string
  error?: string
  result?: unknown
}

export interface WorkspaceRecipeRun {
  id: string
  recipe_id: string
  recipe_name?: string
  workspace_id: string
  user_id: string
  status: 'running' | 'success' | 'failed' | 'stopped'
  trigger_type: RecipeTriggerType
  mode: OrbytMode
  started_at: string
  finished_at?: string
  duration_ms?: number
  step_results: StepExecutionResult[]
  error_message?: string
  created_at: string
}

export async function fetchWorkspaceRecipes(
  mode?: OrbytMode | 'all',
  token?: string
): Promise<WorkspaceRecipe[]> {
  const url = mode && mode !== 'all'
    ? `/api/workspace/recipes?mode=${encodeURIComponent(mode)}`
    : '/api/workspace/recipes'
  const res = await fetch(url, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch automation recipes')
  }
  return data.recipes || []
}

export async function createWorkspaceRecipe(
  recipe: Partial<WorkspaceRecipe>,
  token?: string
): Promise<WorkspaceRecipe> {
  const res = await fetch('/api/workspace/recipes', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(recipe),
  })
  const data = await res.json()
  if (!data.ok || !data.recipe) {
    throw new Error(data.error || 'Failed to create automation recipe')
  }
  return data.recipe
}

export async function updateWorkspaceRecipe(
  id: string,
  updates: Partial<WorkspaceRecipe>,
  token?: string
): Promise<WorkspaceRecipe> {
  const res = await fetch(`/api/workspace/recipes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const data = await res.json()
  if (!data.ok || !data.recipe) {
    throw new Error(data.error || 'Failed to update automation recipe')
  }
  return data.recipe
}

export async function duplicateWorkspaceRecipe(
  id: string,
  token?: string
): Promise<WorkspaceRecipe> {
  const res = await fetch(`/api/workspace/recipes/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok || !data.recipe) {
    throw new Error(data.error || 'Failed to duplicate automation recipe')
  }
  return data.recipe
}

export async function deleteWorkspaceRecipe(
  id: string,
  token?: string
): Promise<void> {
  const res = await fetch(`/api/workspace/recipes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete automation recipe')
  }
}

export async function runWorkspaceRecipe(
  id: string,
  token?: string
): Promise<{
  ok: boolean
  run: WorkspaceRecipeRun
  success: boolean
  stopped?: boolean
  message?: string
  error?: string
}> {
  const res = await fetch(`/api/workspace/recipes/${encodeURIComponent(id)}/run`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to execute automation recipe')
  }
  return data
}

export async function fetchRecipeRuns(
  recipeId: string,
  token?: string
): Promise<WorkspaceRecipeRun[]> {
  const res = await fetch(`/api/workspace/recipes/${encodeURIComponent(recipeId)}/runs`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch recipe runs')
  }
  return data.runs || []
}

export async function fetchGlobalRecipeRuns(
  token?: string
): Promise<WorkspaceRecipeRun[]> {
  const res = await fetch('/api/workspace/recipe-runs', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch execution history')
  }
  return data.runs || []
}

// ============================================================================
// Phase 7: Blueprints & Sharing Types & API Client
// ============================================================================

export interface BlueprintContentPage {
  title: string
  icon?: string
  blocks?: Array<{ type: string; content: string; properties?: Record<string, unknown> }>
}

export interface BlueprintContentBundle {
  pages?: BlueprintContentPage[]
}

export interface BlueprintShare {
  id: string
  blueprint_id: string
  shared_by_user_id: string
  shared_with_email: string
  shared_with_user_id?: string | null
  permission: 'view' | 'edit'
  created_at: string
}

export interface WorkspaceBlueprint {
  id: string
  workspace_id: string
  user_id: string
  name: string
  description?: string
  version: number
  target_mode: OrbytMode
  config: {
    dashboard_layout?: DashboardLayout
    sidebar_preferences?: SidebarPreferences
    mode_preferences?: Record<string, ModePreference>
    custom_shortcuts?: Array<{ title: string; url: string; mode?: string }>
  }
  include_content: boolean
  content_bundle?: BlueprintContentBundle
  created_at: string
  updated_at: string
  owner_email?: string
  owner_name?: string
  user_permission: 'owner' | 'view' | 'edit'
  share_count?: number
}

export interface ExportedBlueprintFile {
  format: 'orbyt-blueprint'
  version: 1
  exported_at: string
  blueprint: {
    name: string
    description?: string
    target_mode: OrbytMode
    config: WorkspaceBlueprint['config']
    include_content: boolean
    content_bundle?: BlueprintContentBundle
  }
}

export async function fetchWorkspaceBlueprints(
  mode?: OrbytMode | 'all',
  token?: string
): Promise<WorkspaceBlueprint[]> {
  const url = mode && mode !== 'all'
    ? `/api/workspace/blueprints?mode=${encodeURIComponent(mode)}`
    : '/api/workspace/blueprints'
  const res = await fetch(url, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to fetch blueprints')
  }
  return data.blueprints || []
}

export async function fetchWorkspaceBlueprint(
  id: string,
  token?: string
): Promise<{ blueprint: WorkspaceBlueprint; shares: BlueprintShare[] }> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok || !data.blueprint) {
    throw new Error(data.error || 'Failed to fetch blueprint details')
  }
  return { blueprint: data.blueprint, shares: data.shares || [] }
}

export async function createWorkspaceBlueprint(
  blueprint: Partial<WorkspaceBlueprint>,
  token?: string
): Promise<WorkspaceBlueprint> {
  const res = await fetch('/api/workspace/blueprints', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(blueprint),
  })
  const data = await res.json()
  if (!data.ok || !data.blueprint) {
    throw new Error(data.error || 'Failed to create blueprint')
  }
  return data.blueprint
}

export async function updateWorkspaceBlueprint(
  id: string,
  updates: Partial<WorkspaceBlueprint>,
  token?: string
): Promise<WorkspaceBlueprint> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(updates),
  })
  const data = await res.json()
  if (!data.ok || !data.blueprint) {
    throw new Error(data.error || 'Failed to update blueprint')
  }
  return data.blueprint
}

export async function duplicateWorkspaceBlueprint(
  id: string,
  token?: string
): Promise<WorkspaceBlueprint> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok || !data.blueprint) {
    throw new Error(data.error || 'Failed to duplicate blueprint')
  }
  return data.blueprint
}

export async function deleteWorkspaceBlueprint(
  id: string,
  token?: string
): Promise<void> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to delete blueprint')
  }
}

export async function shareWorkspaceBlueprint(
  id: string,
  data: { email: string; permission: 'view' | 'edit' },
  token?: string
): Promise<BlueprintShare> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}/shares`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(data),
  })
  const resData = await res.json()
  if (!resData.ok || !resData.share) {
    throw new Error(resData.error || 'Failed to share blueprint')
  }
  return resData.share
}

export async function revokeWorkspaceBlueprintShare(
  id: string,
  shareId: string,
  token?: string
): Promise<void> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}/shares/${encodeURIComponent(shareId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to revoke share')
  }
}

export async function applyWorkspaceBlueprint(
  id: string,
  options: {
    apply_mode?: boolean
    apply_dashboard?: boolean
    apply_sidebar?: boolean
    apply_mode_prefs?: boolean
    apply_content?: boolean
  } = {},
  token?: string
): Promise<{
  ok: boolean
  message: string
  interfaceSettings: InterfaceSettings
  appliedMode: OrbytMode
  createdPagesCount?: number
}> {
  const res = await fetch(`/api/workspace/blueprints/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify(options),
  })
  const data = await res.json()
  if (!data.ok) {
    throw new Error(data.error || 'Failed to apply blueprint')
  }
  return data
}

export async function importWorkspaceBlueprint(
  fileContent: string,
  token?: string
): Promise<WorkspaceBlueprint> {
  const res = await fetch('/api/workspace/blueprints/import', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: fileContent,
  })
  const data = await res.json()
  if (!data.ok || !data.blueprint) {
    throw new Error(data.error || 'Failed to import blueprint')
  }
  return data.blueprint
}

// ============================================================================
// PHASE 8: NATURAL LANGUAGE & VOICE TYPES AND CLIENT API
// ============================================================================

export type NaturalLanguageIntentType =
  | 'create_page'
  | 'switch_mode'
  | 'search_content'
  | 'create_deadline'
  | 'open_blueprints'
  | 'apply_blueprint'
  | 'run_recipe'
  | 'add_task'
  | 'navigate_dashboard'
  | 'navigate_automations'
  | 'navigate_settings'
  | 'delete_page'
  | 'delete_deadline'
  | 'view_analytics'
  | 'view_revisions'
  | 'view_backlinks'
  | 'unsupported'

export interface NaturalLanguageInterpretation {
  ok: boolean
  intent: NaturalLanguageIntentType
  actionId?: string
  parameters?: Record<string, unknown>
  interpretedText?: string
  clarificationNeeded?: boolean
  clarificationPrompt?: string
  requiresConfirmation?: boolean
  destructive?: boolean
  recipeId?: string
  blueprintId?: string
  pageId?: string
  deadlineId?: string
  error?: string
}

export async function interpretNaturalLanguage(
  text: string,
  activeMode?: OrbytMode,
  token?: string
): Promise<NaturalLanguageInterpretation> {
  const res = await fetch('/api/workspace/nlp/interpret', {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ text, activeMode }),
  })
  let data: NaturalLanguageInterpretation
  try {
    data = await res.json()
  } catch {
    throw new Error('Server returned an invalid response.')
  }
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(data.error || 'Authentication required. Please sign in to access Natural Language.')
    }
    if (res.status === 400) {
      throw new Error(data.error || 'Malformed command request.')
    }
    throw new Error(data.error || 'Server error processing natural language command.')
  }
  return data
}

// ============================================================================
// PHASE 9: ADVANCED CAPABILITIES TYPES & CLIENT API
// ============================================================================

export interface PageRevision {
  id: string
  page_id: string
  title: string
  summary?: string
  block_count: number
  blocks?: PageBlock[]
  created_at: string
}

export interface PageBacklink {
  pageId: string
  title: string
  icon: string
  mode: OrbytMode
  updatedAt: string
  snippets: string[]
  mentionCount: number
}

export interface WorkspaceGraphNode {
  id: string
  title: string
  icon: string
  mode: OrbytMode
  blockCount: number
}

export interface WorkspaceGraphLink {
  source: string
  target: string
  label: string
}

export interface WorkspaceGraphData {
  nodes: WorkspaceGraphNode[]
  links: WorkspaceGraphLink[]
}

export interface WorkspaceAnalytics {
  pages: {
    total: number
    pinned: number
    byMode: Record<string, number>
  }
  content: {
    totalBlocks: number
    paragraphs: number
    headings: number
    codeBlocks: number
    lists: number
    checklists: number
    completedChecklists: number
    checklistCompletionRate: number
  }
  deadlines: {
    total: number
    completed: number
    pending: number
    overdue: number
    dueSoon: number
  }
  automations: {
    totalRecipes: number
    activeRecipes: number
    totalRuns: number
    successfulRuns: number
    failedRuns: number
    successRate: number
  }
  blueprints: {
    total: number
  }
  generatedAt: string
}

export async function fetchPageRevisions(pageId: string, token?: string): Promise<PageRevision[]> {
  const res = await fetch(`/api/workspace/pages/${pageId}/revisions`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to fetch page revisions')
  }
  return data.revisions || []
}

export async function createPageRevision(
  pageId: string,
  summary?: string,
  token?: string
): Promise<PageRevision> {
  const res = await fetch(`/api/workspace/pages/${pageId}/revisions`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
    body: JSON.stringify({ summary }),
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to create revision snapshot')
  }
  return data.revision
}

export async function restorePageRevision(
  pageId: string,
  revisionId: string,
  token?: string
): Promise<{ ok: boolean; restoredAt: string; blocks: PageBlock[] }> {
  const res = await fetch(`/api/workspace/pages/${pageId}/revisions/${revisionId}/restore`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to restore page revision')
  }
  return data
}

export async function fetchPageBacklinks(
  pageId: string,
  token?: string
): Promise<{ targetTitle: string; backlinks: PageBacklink[] }> {
  const res = await fetch(`/api/workspace/pages/${pageId}/backlinks`, {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to fetch page backlinks')
  }
  return {
    targetTitle: data.targetTitle || '',
    backlinks: data.backlinks || [],
  }
}

export async function fetchWorkspaceAnalytics(token?: string): Promise<WorkspaceAnalytics> {
  const res = await fetch('/api/workspace/analytics', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to fetch workspace analytics')
  }
  return data.analytics
}

export async function fetchWorkspaceGraph(token?: string): Promise<WorkspaceGraphData> {
  const res = await fetch('/api/workspace/graph', {
    method: 'GET',
    headers: getAuthHeaders(token),
    credentials: 'include',
  })
  const data = await res.json()
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to fetch workspace knowledge graph')
  }
  return {
    nodes: data.nodes || [],
    links: data.links || [],
  }
}





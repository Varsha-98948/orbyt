export const MODES = ['Work', 'Personal', 'Study', 'Projects'] as const
export type Mode = (typeof MODES)[number]

export interface User {
  id: string
  email: string
  name: string
  emailVerified: boolean
}

export interface Workspace {
  id: string
  name: string
  description: string | null
  timezone: string | null
  onboarded_at: string | null
}

export interface Page {
  id: string
  title: string
  /** Start of the page's text, for lists. */
  content: string
  icon: string
  mode: Mode
  parent_page_id: string | null
  pinned: boolean
  revision: number
  created_at: string
  updated_at: string
}

export type BlockType = 'paragraph' | 'heading' | 'bulleted_list' | 'numbered_list' | 'checklist' | 'code'

export interface Block {
  id: string
  type: BlockType
  content: string
  properties: { level?: 1 | 2 | 3; checked?: boolean; language?: string }
}

export interface Task {
  id: string
  page_id: string
  content: string
  properties: { checked?: boolean }
  page_title: string
  page_icon: string
  page_mode: Mode
  updated_at: string
}

export interface Deadline {
  id: string
  title: string
  /** YYYY-MM-DD */
  due_date: string
  mode: Mode
  status: 'pending' | 'completed'
}

export type WidgetType = 'recent_pages' | 'pinned_pages' | 'tasks' | 'project_shortcuts' | 'deadlines'

export interface Widget {
  id: string
  type: WidgetType
  title: string
  enabled: boolean
  settings: { limit?: number; mode?: 'all' | Mode; showCompleted?: boolean }
}

export interface DashboardLayout {
  widgets: Widget[]
}

export interface SidebarSection {
  id: string
  label: string
  visible: boolean
  locked?: boolean
}

export interface InterfaceSettings {
  active_mode: Mode
  dashboard_layout: DashboardLayout
  sidebar_preferences: { sections: SidebarSection[] }
  custom_shortcuts: { title: string; url: string; mode?: Mode }[]
  mode_preferences: Partial<Record<Mode, { dashboard_layout: DashboardLayout }>>
  can_undo: boolean
}

export type ActionId =
  | 'page:create'
  | 'page:pin'
  | 'task:create-deadline'
  | 'task:add-checklist-item'
  | 'task:toggle-status'
  | 'mode:switch'
  | 'tool:open'

export interface RecipeStep {
  action_id: ActionId
  params: Record<string, string | boolean | undefined>
  continue_on_error?: boolean
}

export interface RecipeCondition {
  field: 'always' | 'mode' | 'page_count' | 'pending_deadlines' | 'day_of_week'
  operator: string
  value?: string | number
}

export type RunStatus = 'running' | 'success' | 'failed' | 'stopped'

export interface RecipeDraft {
  name: string
  description: string
  mode: Mode
  enabled: boolean
  trigger_type: 'manual' | 'scheduled'
  trigger_config: { schedule_time?: string; days?: string[] }
  conditions: RecipeCondition[]
  actions: RecipeStep[]
  failure_policy: 'stop' | 'continue'
}

export interface Recipe extends RecipeDraft {
  id: string
  next_run_at: string | null
  last_run_status?: RunStatus | null
  last_run_started_at?: string | null
  last_run_error?: string | null
}

export interface StepResult {
  stepIndex: number
  actionId: ActionId
  status: 'success' | 'failed' | 'skipped'
  message?: string
  error?: string
  result?: { message?: string; pageId?: string; clientDispatch?: string; toolId?: string }
}

export interface RecipeRun {
  id: string
  recipe_id: string
  recipe_name?: string
  status: RunStatus
  trigger_type: 'manual' | 'scheduled'
  started_at: string
  finished_at: string | null
  duration_ms: number
  step_results: StepResult[]
  error_message: string | null
  scheduled_for: string | null
  attempt: number
  retry_at: string | null
}

export interface BlueprintPage {
  title: string
  icon: string
  blocks: Omit<Block, 'id'>[]
}

export interface BlueprintConfig {
  dashboard_layout: DashboardLayout
  sidebar_preferences: { sections: SidebarSection[] } | null
}

export interface Blueprint {
  id: string
  name: string
  description: string | null
  version: number
  target_mode: Mode
  config: BlueprintConfig
  content_bundle: { pages?: BlueprintPage[] }
  user_permission: 'owner' | 'edit' | 'view'
  owner_name: string | null
  owner_email: string | null
  share_count: number
  updated_at: string
}

export interface BlueprintShare {
  id: string
  shared_with_email: string
  permission: 'view' | 'edit'
}

export interface SearchResult {
  id: string
  rawId: string
  type: 'page' | 'content' | 'task' | 'deadline' | 'link'
  title: string
  subtitle?: string
  snippet?: string
  mode: Mode
  pageId?: string
  icon?: string
  checked?: boolean
  dueDate?: string
  url?: string
}

export interface PageLink {
  id: string
  title: string
  url: string
}

export interface Backlink {
  pageId: string
  title: string
  icon: string
  mode: Mode
  linked: boolean
  mentionCount: number
  snippets: string[]
}

export interface Revision {
  id: string
  title: string
  summary: string
  kind: 'auto' | 'manual' | 'backup'
  block_count: number
  created_at: string
  blocks?: Block[]
}

export interface TrashedPage {
  id: string
  title: string
  icon: string
  mode: Mode
  deleted_at: string
  child_count: number
}

export interface PageGraph {
  nodes: { id: string; title: string; icon: string; mode: Mode; blockCount: number }[]
  links: { source: string; target: string }[]
}

export interface Analytics {
  pages: { total: number; pinned: number; activeThisWeek: number; byMode: Record<Mode, number> }
  content: { totalBlocks: number; checklists: number; completedChecklists: number; checklistCompletionRate: number | null }
  deadlines: { total: number; completed: number; pending: number; overdue: number; dueSoon: number }
  automations: { totalRecipes: number; activeRecipes: number; totalRuns: number; failedRuns: number; successRate: number | null }
  blueprints: { total: number }
}

export interface Interpretation {
  ok: true
  intent: string
  actionId?: string
  clarificationNeeded: boolean
  clarificationPrompt?: string
  interpretedText: string
  parameters: Record<string, string>
  requiresConfirmation: boolean
  destructive: boolean
  pageId?: string
  deadlineId?: string
  recipeId?: string
  blueprintId?: string
}

export interface Bootstrap {
  user: User
  workspace: Workspace
  created: boolean
  settings: InterfaceSettings
  pages: Page[]
  tasks: Task[]
  deadlines: Deadline[]
  recipes: Recipe[]
  blueprints: Blueprint[]
}

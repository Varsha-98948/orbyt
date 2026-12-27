/** A mode is known by its name. */
export type Mode = string

export interface ModeInfo {
  name: Mode
  /** One of the ready-made colours, or any other as #rrggbb. */
  tone: string
  /** One of the drawn signs, or an emoji. */
  symbol: string
  /** Whether other people were invited to all of it. */
  shared?: boolean
}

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
  /** Whether other people were invited to it. */
  shared?: boolean
  /** Whether anyone with its private link can read it. */
  linked?: boolean
}

/** A page that belongs to someone else. */
export interface SharedPage {
  id: string
  title: string
  content: string
  icon: string
  role: 'view' | 'edit'
  owner_name: string
  created_at: string
  updated_at: string
  shared_at: string
  /** Until this user has opened it once. */
  unopened: boolean
  /** The invitation to a whole mode it came with, and the page it sits in there. */
  mode_share_id: string | null
  parent_page_id: string | null
}

/** A mode that belongs to someone else. */
export interface SharedMode {
  /** Of the invitation. */
  id: string
  name: string
  tone: string
  symbol: string
  role: 'view' | 'edit'
  owner_name: string
  shared_at: string
  unopened: boolean
}

export interface PagePerson {
  id: string
  email: string
  role: 'view' | 'edit'
  opened_at: string | null
}

/** Something the user should hear about. Which facts are in `data` depends on the kind. */
export interface Notification {
  id: string
  kind: 'invite' | 'mode_invite' | 'mode_opened' | 'opened' | 'edited' | 'deadline' | 'run_failed'
  data: {
    page_id?: string
    title?: string
    icon?: string
    share_id?: string
    symbol?: string
    tone?: string
    person?: string
    role?: 'view' | 'edit'
    deadline_id?: string
    recipe_id?: string
    name?: string
    message?: string
  }
  created_at: string
  read_at: string | null
}

export type ConnectionKind = 'discord' | 'slack' | 'zapier' | 'make' | 'ifttt' | 'n8n' | 'custom'
/** Another website that automations can send to. Its address is a secret, so only the start of it is shown. */
export interface Connection {
  id: string
  kind: ConnectionKind
  name: string
  address: string
  created_at: string
  last_used_at: string | null
  last_error: string | null
}

/** What a private link shows. */
export interface LinkedPage {
  title: string
  icon: string
  updated_at: string
  blocks: Omit<Block, 'id'>[]
}

export type BlockType = 'paragraph' | 'heading' | 'bulleted_list' | 'numbered_list' | 'checklist' | 'code' | 'toggle' | 'quote' | 'callout' | 'divider' | 'table'

export interface Block {
  id: string
  type: BlockType
  content: string
  properties: {
    level?: 1 | 2 | 3
    checked?: boolean
    language?: string
    /** How deep it sits. A block belongs to the nearest one above that sits less deep. */
    indent?: number
    /** Whether a toggle shows what is inside it. */
    open?: boolean
    /** The sign of a callout. */
    icon?: string
    /** Whether the first row of a table names its columns. */
    header?: boolean
  }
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

export type WidgetType = 'agenda' | 'capture' | 'tasks' | 'deadlines' | 'recent_pages' | 'pinned_pages' | 'project_shortcuts' | 'note' | 'links' | 'countdown' | 'progress'
/** Columns out of six. */
export type TileSize = 2 | 3 | 4 | 6

export interface Widget {
  id: string
  type: WidgetType
  title: string
  enabled: boolean
  settings: { limit?: number; mode?: 'all' | Mode; showCompleted?: boolean; size?: TileSize; tone?: string; text?: string; date?: string; country?: string; links?: { title: string; url: string }[] }
}

/** A day with a name. `note` says where it holds, or that its date may change. */
export interface Holiday { date: string; name: string; public: boolean; note: string }
export interface Holidays { country: string | null; countries: { code: string; name: string }[]; days: Holiday[] }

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
  | 'page:append'
  | 'web:send'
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

export type RunStatus = 'queued' | 'running' | 'success' | 'failed' | 'stopped'

export type TriggerType = 'manual' | 'scheduled' | 'webhook'

export interface RecipeDraft {
  name: string
  description: string
  mode: Mode
  enabled: boolean
  trigger_type: TriggerType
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
  /** The secret end of the address other websites call to run it. */
  hook_token?: string | null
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
  trigger_type: TriggerType
  started_at: string
  finished_at: string | null
  duration_ms: number
  step_results: StepResult[]
  error_message: string | null
  scheduled_for: string | null
  attempt: number
  retry_at: string | null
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
  modes: ModeInfo[]
  shared: SharedPage[]
  sharedModes: SharedMode[]
  notifications: Notification[]
}

export interface DesktopRelease {
  version: string
  publishedAt: string
  notes: string
  /** The release on GitHub. */
  page: string
  windows: { url: string; name: string; size: number; sha256: string | null }
}

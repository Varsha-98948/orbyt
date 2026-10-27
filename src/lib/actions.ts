import { type OrbytMode, type WorkspacePage } from './api'

export type ActionCategory =
  | 'page'
  | 'mode'
  | 'task'
  | 'navigation'
  | 'tool'
  | 'view'
  | 'automation'
  | 'blueprint'
  | 'assistant'

export interface ActionContext {
  activeMode: OrbytMode
  selectedPage: WorkspacePage | null
  pages: WorkspacePage[]
  sessionToken?: string | null
  userId?: string | null
  // UI dispatch operations
  openCommandPalette: (initialQuery?: string) => void
  closeCommandPalette: () => void
  openNewPageModal: (parentId?: string | null) => void
  openDeadlinesModal: () => void
  openDashboardCustomizer: () => void
  openSidebarCustomizer: () => void
  openSettingsModal: () => void
  switchMode: (mode: OrbytMode) => Promise<void> | void
  selectPage: (page: WorkspacePage) => void
  goToDashboard: () => void
  createPage?: (title?: string, mode?: OrbytMode, parentId?: string | null) => Promise<WorkspacePage | null>
  createChecklistItem?: (content: string) => Promise<void> | void
  notify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void
  // Phase 6 Automations
  openAutomationsView?: () => void
  openCreateRecipeModal?: () => void
  runRecipe?: (recipeId: string) => Promise<void>
  // Phase 7 Blueprints
  openBlueprintsView?: () => void
  openCreateBlueprintModal?: () => void
  applyBlueprint?: (blueprintId: string) => Promise<void>
  // Phase 8 Natural Language & Voice
  openAssistantModal?: (initialPrompt?: string, autoListen?: boolean) => void
  deletePage?: (pageId: string) => Promise<void>
  deleteDeadline?: (deadlineId: string) => Promise<void>
  createDeadline?: (title: string, dueDate: string, mode?: OrbytMode) => Promise<void>
  // Phase 9 Advanced Capabilities
  openAnalyticsModal?: () => void
  openRevisionsModal?: () => void
  openBacklinksDrawer?: () => void
}

export interface ActionDefinition {
  id: string
  label: string | ((context: ActionContext) => string)
  description: string
  category: ActionCategory
  shortcut?: string
  icon?: string
  keywords?: string[]
  isAvailable?: (context: ActionContext) => boolean
  run: (context: ActionContext, payload?: unknown) => Promise<void> | void
}

// ============================================================================
// Explicitly Configured External Tools Allowlist (Safe Execution)
// ============================================================================

export interface RegisteredTool {
  id: string
  label: string
  url: string
  icon: string
  description: string
}

export const REGISTERED_EXTERNAL_TOOLS: readonly RegisteredTool[] = [
  {
    id: 'tool:github',
    label: 'Open GitHub',
    url: 'https://github.com',
    icon: '🐙',
    description: 'Open GitHub repositories and issues in a new tab',
  },
  {
    id: 'tool:neon-console',
    label: 'Open Neon Console',
    url: 'https://console.neon.tech',
    icon: '🐘',
    description: 'Manage Neon Postgres database & branches',
  },
  {
    id: 'tool:google-calendar',
    label: 'Open Google Calendar',
    url: 'https://calendar.google.com',
    icon: '📅',
    description: 'Review schedule, deadlines, and meetings',
  },
  {
    id: 'tool:documentation',
    label: 'Open Vite / React Docs',
    url: 'https://vite.dev',
    icon: '📖',
    description: 'Reference developer and framework documentation',
  },
] as const

/**
 * Strictly verifies target toolId against the allowlist before opening.
 * Never executes arbitrary URLs or code.
 */
export function safeOpenExternalTool(toolId: string): boolean {
  const match = REGISTERED_EXTERNAL_TOOLS.find((t) => t.id === toolId)
  if (!match) {
    console.warn(`[Security] Rejected execution of unregistered external tool: ${toolId}`)
    return false
  }
  window.open(match.url, '_blank', 'noopener,noreferrer')
  return true
}

// ============================================================================
// Central Action Registry Implementation
// ============================================================================

export class ActionRegistry {
  private actions = new Map<string, ActionDefinition>()

  constructor() {
    this.registerDefaults()
  }

  register(action: ActionDefinition) {
    this.actions.set(action.id, action)
  }

  unregister(actionId: string) {
    this.actions.delete(actionId)
  }

  get(actionId: string): ActionDefinition | undefined {
    return this.actions.get(actionId)
  }

  getAll(): ActionDefinition[] {
    return Array.from(this.actions.values())
  }

  getAvailable(context: ActionContext): ActionDefinition[] {
    return this.getAll().filter((a) => (a.isAvailable ? a.isAvailable(context) : true))
  }

  async execute(actionId: string, context: ActionContext, payload?: unknown): Promise<boolean> {
    const action = this.actions.get(actionId)
    if (!action) {
      console.warn(`[ActionRegistry] Action not found: ${actionId}`)
      return false
    }
    if (action.isAvailable && !action.isAvailable(context)) {
      console.warn(`[ActionRegistry] Action not available in current context: ${actionId}`)
      return false
    }
    try {
      await action.run(context, payload)
      return true
    } catch (err) {
      console.error(`[ActionRegistry] Error executing action ${actionId}:`, err)
      return false
    }
  }

  private registerDefaults() {
    // 1. Page creation
    this.register({
      id: 'page:create',
      label: (ctx) => `Create Page in ${ctx.activeMode}`,
      description: 'Create a new page in the current mode',
      category: 'page',
      shortcut: 'Alt+N',
      icon: '➕',
      keywords: ['new', 'page', 'doc', 'create', 'note', 'document'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.openNewPageModal(null)
      },
    })

    // 2. Global search and navigation
    this.register({
      id: 'nav:search-pages',
      label: 'Search Pages & Workspace',
      description: 'Search across all pages, notes, tasks, deadlines, and links',
      category: 'navigation',
      shortcut: 'Ctrl+K',
      icon: '🔍',
      keywords: ['search', 'find', 'lookup', 'goto', 'open'],
      run: (ctx) => {
        ctx.openCommandPalette()
      },
    })

    this.register({
      id: 'nav:go-dashboard',
      label: 'Go to Mode Dashboard',
      description: 'Open the workspace dashboard and widgets for active mode',
      category: 'navigation',
      shortcut: 'Alt+H',
      icon: '📊',
      keywords: ['home', 'dashboard', 'overview', 'widgets'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.goToDashboard()
      },
    })

    // 3. Mode switching
    const MODES: { id: OrbytMode; label: string; icon: string; shortcut: string }[] = [
      { id: 'Work', label: 'Work', icon: '💼', shortcut: 'Alt+1' },
      { id: 'Personal', label: 'Personal', icon: '🪐', shortcut: 'Alt+2' },
      { id: 'Study', label: 'Study', icon: '📚', shortcut: 'Alt+3' },
      { id: 'Projects', label: 'Projects', icon: '⚡', shortcut: 'Alt+4' },
    ]

    for (const m of MODES) {
      this.register({
        id: `mode:switch-${m.id.toLowerCase()}`,
        label: `Switch to ${m.label} Mode`,
        description: `Set active mode to ${m.label} and load its context`,
        category: 'mode',
        shortcut: m.shortcut,
        icon: m.icon,
        keywords: ['mode', 'switch', m.label.toLowerCase(), 'context'],
        run: async (ctx) => {
          ctx.closeCommandPalette()
          await ctx.switchMode(m.id)
        },
      })
    }

    // 4. Task and Deadline creation
    this.register({
      id: 'task:create-deadline',
      label: 'Add Target Milestone / Deadline',
      description: 'Create a milestone or task deadline with due date in active mode',
      category: 'task',
      shortcut: 'Alt+D',
      icon: '🎯',
      keywords: ['task', 'deadline', 'milestone', 'due', 'date'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.openDeadlinesModal()
      },
    })

    this.register({
      id: 'task:add-checklist-item',
      label: 'Add Checklist Task to Page',
      description: 'Add an interactive checkbox task to the currently open page',
      category: 'task',
      shortcut: 'Alt+T',
      icon: '☑️',
      keywords: ['checklist', 'task', 'todo', 'check', 'item'],
      isAvailable: (ctx) => !!ctx.selectedPage,
      run: async (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.createChecklistItem) {
          await ctx.createChecklistItem('New task item')
        } else {
          ctx.notify?.('Open a page to add a checklist task item', 'warning')
        }
      },
    })

    // 5. Registered External Tools
    for (const tool of REGISTERED_EXTERNAL_TOOLS) {
      this.register({
        id: tool.id,
        label: tool.label,
        description: tool.description,
        category: 'tool',
        icon: tool.icon,
        keywords: ['tool', 'external', tool.label.toLowerCase(), 'open', 'web'],
        run: (ctx) => {
          ctx.closeCommandPalette()
          safeOpenExternalTool(tool.id)
        },
      })
    }

    // 6. View & Configuration
    this.register({
      id: 'view:customize-dashboard',
      label: 'Customize Dashboard Widgets',
      description: 'Add, remove, and reorder dashboard widgets for active mode',
      category: 'view',
      icon: '🎨',
      keywords: ['customize', 'dashboard', 'widgets', 'layout'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.openDashboardCustomizer()
      },
    })

    this.register({
      id: 'view:customize-sidebar',
      label: 'Customize Sidebar Navigation',
      description: 'Show, hide, and reorder sidebar navigation sections',
      category: 'view',
      icon: '📑',
      keywords: ['customize', 'sidebar', 'sections', 'navigation'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.openSidebarCustomizer()
      },
    })

    this.register({
      id: 'view:settings',
      label: 'Workspace Settings',
      description: 'View active mode status and account configuration',
      category: 'view',
      icon: '⚙️',
      keywords: ['settings', 'preferences', 'account', 'profile'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        ctx.openSettingsModal()
      },
    })

    // 7. Automation actions (Phase 6)
    this.register({
      id: 'automation:open-view',
      label: 'Open Automations & Recipes',
      description: 'Build, manage, and run automated routines and multi-step workflows',
      category: 'automation',
      shortcut: 'Alt+A',
      icon: '⚡',
      keywords: ['automation', 'recipe', 'workflow', 'routine', 'trigger', 'run', 'recipes'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openAutomationsView) {
          ctx.openAutomationsView()
        } else {
          ctx.notify?.('Opening Automations view...', 'info')
        }
      },
    })

    this.register({
      id: 'automation:create-recipe',
      label: 'Create Automation Recipe',
      description: 'Build a new automation with custom triggers, conditions, and actions',
      category: 'automation',
      icon: '✨',
      keywords: ['new automation', 'create recipe', 'add automation', 'workflow builder'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openCreateRecipeModal) {
          ctx.openCreateRecipeModal()
        } else if (ctx.openAutomationsView) {
          ctx.openAutomationsView()
        }
      },
    })

    // 8. Blueprint actions (Phase 7)
    this.register({
      id: 'blueprint:open-view',
      label: 'Open Workspace Blueprints',
      description: 'Browse, manage, share, and apply interface blueprints and presets',
      category: 'blueprint',
      shortcut: 'Alt+B',
      icon: '📐',
      keywords: ['blueprint', 'template', 'layout', 'preset', 'share', 'export', 'import'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openBlueprintsView) {
          ctx.openBlueprintsView()
        } else {
          ctx.notify?.('Opening Blueprints view...', 'info')
        }
      },
    })

    this.register({
      id: 'blueprint:create',
      label: 'Capture Blueprint from Interface',
      description: 'Save current dashboard and sidebar layout as a reusable blueprint',
      category: 'blueprint',
      icon: '📸',
      keywords: ['new blueprint', 'create blueprint', 'capture template', 'save layout'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openCreateBlueprintModal) {
          ctx.openCreateBlueprintModal()
        } else if (ctx.openBlueprintsView) {
          ctx.openBlueprintsView()
        }
      },
    })

    // Phase 8: Natural Language & Voice Actions
    this.register({
      id: 'assistant:open',
      label: 'Ask Orbyt (Natural Language & Voice)',
      description: 'Interact with your workspace using natural plain English or voice commands',
      category: 'assistant',
      shortcut: 'Alt+L',
      icon: '✨',
      keywords: ['ai', 'voice', 'natural language', 'assistant', 'ask', 'prompt', 'talk', 'speech'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openAssistantModal) {
          ctx.openAssistantModal()
        } else {
          ctx.notify?.('Opening Natural Language Assistant...', 'info')
        }
      },
    })

    this.register({
      id: 'assistant:voice',
      label: 'Voice Command (Start Listening)',
      description: 'Speak a command to create pages, change modes, or run automations',
      category: 'assistant',
      icon: '🎙️',
      keywords: ['mic', 'microphone', 'voice', 'speak', 'audio', 'listen'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openAssistantModal) {
          ctx.openAssistantModal(undefined, true)
        } else {
          ctx.notify?.('Voice command requires the Natural Language Assistant', 'info')
        }
      },
    })

    // Phase 9: Advanced Capabilities Actions
    this.register({
      id: 'workspace:view-analytics',
      label: 'Workspace Analytics & Insights',
      description: 'Review productivity velocity, mode balance, checklist progress, and automation success',
      category: 'view',
      shortcut: 'Ctrl+Shift+A',
      icon: '📊',
      keywords: ['analytics', 'metrics', 'stats', 'velocity', 'productivity', 'momentum', 'charts', 'report'],
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openAnalyticsModal) {
          ctx.openAnalyticsModal()
        } else {
          ctx.notify?.('Opening Workspace Analytics...', 'info')
        }
      },
    })

    this.register({
      id: 'page:view-history',
      label: 'Page Revision History',
      description: 'Inspect past versions and snapshot checkpoints, with one-click restore',
      category: 'page',
      shortcut: 'Ctrl+Shift+H',
      icon: '⏱️',
      keywords: ['history', 'revisions', 'restore', 'versions', 'snapshots', 'backups', 'previous'],
      isAvailable: (ctx) => Boolean(ctx.selectedPage),
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openRevisionsModal) {
          ctx.openRevisionsModal()
        } else {
          ctx.notify?.('Select a page to view revision history', 'warning')
        }
      },
    })

    this.register({
      id: 'page:view-backlinks',
      label: 'View Linked References & Backlinks',
      description: 'Find other workspace pages that reference or link to the current page',
      category: 'page',
      icon: '🔗',
      keywords: ['backlinks', 'references', 'mentions', 'connections', 'links', 'graph'],
      isAvailable: (ctx) => Boolean(ctx.selectedPage),
      run: (ctx) => {
        ctx.closeCommandPalette()
        if (ctx.openBacklinksDrawer) {
          ctx.openBacklinksDrawer()
        } else {
          ctx.notify?.('Viewing page backlinks...', 'info')
        }
      },
    })
  }
}

// Global default singleton instance
export const actionRegistry = new ActionRegistry()

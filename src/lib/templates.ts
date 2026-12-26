import type { BlueprintConfig, Mode, RecipeDraft, SidebarSection } from './types'

/** Ready-made recipes. */
export const RECIPE_TEMPLATES: RecipeDraft[] = [
  {
    name: 'Morning Work Setup',
    description: 'Switches to Work, opens GitHub and starts today’s stand-up note.',
    mode: 'Work', enabled: true, trigger_type: 'manual', trigger_config: {}, conditions: [], failure_policy: 'stop',
    actions: [
      { action_id: 'mode:switch', params: { target_mode: 'Work' } },
      { action_id: 'tool:open', params: { tool_id: 'tool:github' } },
      { action_id: 'page:create', params: { title: 'Stand-up {{date}}', mode: 'Work', icon: '⚡', initial_content: 'Top three priorities for today' } },
    ],
  },
  {
    name: 'Weekly Planning Routine',
    description: 'Adds a deadline to review your goals and starts a planning page, every Monday at 09:00.',
    mode: 'Personal', enabled: true, trigger_type: 'scheduled', trigger_config: { schedule_time: '09:00', days: ['Mon'] }, conditions: [], failure_policy: 'stop',
    actions: [
      { action_id: 'task:create-deadline', params: { title: 'Review weekly goals', due_date: '+7d', mode: 'Personal' } },
      { action_id: 'page:create', params: { title: 'Plan for the week of {{date}}', mode: 'Personal', icon: '📝', initial_content: 'What matters most this week' } },
    ],
  },
  {
    name: 'Project Documentation Sprint',
    description: 'Creates a design document and a sign-off deadline a week away.',
    mode: 'Projects', enabled: true, trigger_type: 'manual', trigger_config: {}, conditions: [], failure_policy: 'stop',
    actions: [
      { action_id: 'mode:switch', params: { target_mode: 'Projects' } },
      { action_id: 'page:create', params: { title: 'Architecture specification', mode: 'Projects', icon: '🛠️', initial_content: 'Overview\nDatabase schema\nAPI contracts' } },
      { action_id: 'task:create-deadline', params: { title: 'Architecture sign-off', due_date: '+7d', mode: 'Projects' } },
    ],
  },
]

const section = (id: string, label: string, visible = true): SidebarSection => ({ id, label, visible })

export interface Preset {
  name: string
  description: string
  target_mode: Mode
  config: BlueprintConfig
}

/** Ready-made blueprints. */
export const BLUEPRINT_PRESETS: Preset[] = [
  {
    name: 'Executive Work Dashboard',
    description: 'Deadlines first, then a longer task list and the pages you touched last.',
    target_mode: 'Work',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-deadlines', type: 'deadlines', title: 'Deadlines', enabled: true, settings: {} },
          { id: 'w-tasks', type: 'tasks', title: 'Tasks', enabled: true, settings: { limit: 8 } },
          { id: 'w-recent', type: 'recent_pages', title: 'Recent pages', enabled: true, settings: { limit: 6 } },
        ],
      },
      sidebar_preferences: {
        sections: [
          section('nav_home', 'Home'), section('nav_pages', 'Pages'), section('quick_pinned', 'Pinned'), section('nav_automations', 'Automations'),
          section('nav_blueprints', 'Blueprints'), section('pages_tree', 'Page tree', false), section('nav_analytics', 'Insights'), section('nav_settings', 'Settings'),
        ],
      },
    },
  },
  {
    name: 'Research & Knowledge Lab',
    description: 'Pinned references at the top, with recent notes and a short reading list.',
    target_mode: 'Study',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-pinned', type: 'pinned_pages', title: 'Core references', enabled: true, settings: {} },
          { id: 'w-recent', type: 'recent_pages', title: 'Recent notes', enabled: true, settings: { limit: 8 } },
          { id: 'w-tasks', type: 'tasks', title: 'Reading list', enabled: true, settings: { limit: 5 } },
        ],
      },
      sidebar_preferences: {
        sections: [
          section('nav_home', 'Home'), section('pages_tree', 'Knowledge tree'), section('quick_pinned', 'Essential papers'), section('nav_pages', 'Pages'),
          section('nav_automations', 'Automations', false), section('nav_blueprints', 'Blueprints'), section('nav_analytics', 'Insights', false), section('nav_settings', 'Settings'),
        ],
      },
    },
  },
  {
    name: 'Engineering Systems Command',
    description: 'Project pages up front, followed by releases and the open backlog.',
    target_mode: 'Projects',
    config: {
      dashboard_layout: {
        widgets: [
          { id: 'w-shortcuts', type: 'project_shortcuts', title: 'Project pages', enabled: true, settings: {} },
          { id: 'w-deadlines', type: 'deadlines', title: 'Releases', enabled: true, settings: {} },
          { id: 'w-tasks', type: 'tasks', title: 'Backlog', enabled: true, settings: {} },
        ],
      },
      sidebar_preferences: {
        sections: [
          section('nav_home', 'Dashboard'), section('nav_pages', 'Architecture docs'), section('pages_tree', 'Page tree'), section('quick_pinned', 'Pinned'),
          section('nav_automations', 'Automations'), section('nav_blueprints', 'Blueprints'), section('nav_analytics', 'Insights'), section('nav_settings', 'Settings'),
        ],
      },
    },
  },
]

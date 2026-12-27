import type { Mode, RecipeDraft } from './types'

/** Ready-made recipes. */
export const RECIPE_TEMPLATES: RecipeDraft[] = [
  {
    name: 'Morning Work Setup',
    description: 'Switches mode, opens GitHub and starts today’s stand-up note.',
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

/** The same recipe for someone whose modes have other names. */
export function forModes(recipe: RecipeDraft, modes: Mode[], active: Mode): RecipeDraft {
  const own = (mode: Mode) => (modes.includes(mode) ? mode : active)
  return {
    ...recipe, mode: own(recipe.mode),
    actions: recipe.actions.map((a) => ({
      ...a, params: { ...a.params, ...(a.params.mode ? { mode: own(String(a.params.mode)) } : {}), ...(a.params.target_mode ? { target_mode: own(String(a.params.target_mode)) } : {}) },
    })),
  }
}

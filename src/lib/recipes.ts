import { TOOLS } from './tools'
import type { ActionId, Mode, Page, Deadline, Recipe, RecipeCondition, RecipeStep } from './types'

export const ACTION_LABELS: Record<ActionId, string> = {
  'page:create': 'Create a page',
  'page:append': 'Add text to a page',
  'task:add-checklist-item': 'Add a task to a page',
  'task:create-deadline': 'Create a deadline',
  'task:toggle-status': 'Update a deadline',
  'page:pin': 'Pin a page',
  'mode:switch': 'Switch mode',
  'web:send': 'Send to a website',
  'tool:open': 'Open a website',
}

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DAY_NAMES: Record<string, string> = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }

/** The due dates a recipe can use, relative to the day it runs. */
export const DUE_OPTIONS: [string, string][] = [
  ['today', 'The day it runs'], ['+1d', '1 day later'], ['+3d', '3 days later'], ['+7d', '1 week later'], ['+14d', '2 weeks later'], ['+30d', '30 days later'],
]

export function describeDays(days: string[] = []) {
  const has = (list: string[]) => list.every((d) => days.includes(d)) && days.length === list.length
  if (has(DAYS)) return 'Every day'
  if (has(DAYS.slice(0, 5))) return 'Weekdays'
  if (has(['Sat', 'Sun'])) return 'Weekends'
  if (days.length === 1) return `Every ${DAY_NAMES[days[0]]}`
  return DAYS.filter((d) => days.includes(d)).join(', ')
}

/** 24-hour "HH:MM" in the reader's own style. */
export const formatTime = (time = '09:00') => new Date(`2000-01-01T${time}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export const describeTrigger = (r: Pick<Recipe, 'trigger_type' | 'trigger_config'>) =>
  r.trigger_type === 'scheduled' ? `${describeDays(r.trigger_config.days)} at ${formatTime(r.trigger_config.schedule_time)}` : r.trigger_type === 'webhook' ? 'When another website calls it' : 'When you run it'

const nameOf = <T extends { id: string; title: string }>(items: T[], id: unknown) => items.find((i) => i.id === id)?.title

export function describeStep(step: RecipeStep, pages: Page[], deadlines: Deadline[]): string {
  const p = step.params
  switch (step.action_id) {
    case 'page:create': return `Create page “${p.title}”`
    case 'page:append': return `Add text to ${nameOf(pages, p.page_id) ?? 'a deleted page'}`
    case 'web:send': return `Send “${p.message}”`
    case 'task:add-checklist-item': return `Add task “${p.content}” to ${nameOf(pages, p.page_id) ?? 'a deleted page'}`
    case 'task:create-deadline': {
      const due = DUE_OPTIONS.find(([v]) => v === (p.due_date ?? 'today'))?.[1].toLowerCase()
      return `Create deadline “${p.title}”, due ${due ?? p.due_date}`
    }
    case 'task:toggle-status': return `Mark ${nameOf(deadlines, p.deadline_id) ?? 'a deleted deadline'} as ${p.status === 'pending' ? 'open' : 'done'}`
    case 'page:pin': return `${p.pinned === false ? 'Unpin' : 'Pin'} ${nameOf(pages, p.page_id) ?? 'a deleted page'}`
    case 'mode:switch': return `Switch to ${p.target_mode}`
    case 'tool:open': return `Open ${TOOLS.find((t) => t.id === p.tool_id)?.label ?? 'a website'}`
  }
}

export function describeCondition(c: RecipeCondition): string | null {
  const least = c.operator === 'gte' ? 'at least' : 'more than'
  switch (c.field) {
    case 'day_of_week': return `Only on ${c.value}`
    case 'page_count': return `Only with ${least} ${c.value} pages in the mode`
    case 'pending_deadlines': return `Only with ${least} ${c.value} open deadlines in the mode`
    case 'mode': return `Only in ${c.value}`
    default: return null
  }
}

export const emptyStep = (action_id: ActionId, mode: Mode): RecipeStep => {
  const params: Record<ActionId, RecipeStep['params']> = {
    'page:create': { title: '', mode, icon: '📄', initial_content: '' },
    'page:append': { page_id: '', content: '' },
    'web:send': { connection_id: '', message: '' },
    'task:add-checklist-item': { page_id: '', content: '' },
    'task:create-deadline': { title: '', due_date: '+7d', mode },
    'task:toggle-status': { deadline_id: '', status: 'completed' },
    'page:pin': { page_id: '', pinned: true },
    'mode:switch': { target_mode: mode },
    'tool:open': { tool_id: TOOLS[0].id },
  }
  return { action_id, params: params[action_id] }
}

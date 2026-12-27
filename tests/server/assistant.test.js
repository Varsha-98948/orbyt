import { describe, expect, it } from 'vitest';
import { interpretCommand, parseDatePhrase } from '../../server/services/assistant.js';

const today = '2026-03-11'; // a Wednesday
const ctx = {
  activeMode: 'Personal', today, modes: ['Work', 'Personal', 'Study', 'Projects', 'Year 2', 'C.S. (lab)'.replace(/[()]/g, '')],
  pages: [{ id: 'p1', title: 'Work Log' }, { id: 'p2', title: 'Budget 2026' }, { id: 'p3', title: 'Budget notes' }, { id: 'p4', title: 'A' }],
  deadlines: [{ id: 'd1', title: 'Launch' }],
  recipes: [{ id: 'r1', name: 'Morning setup' }],
};
const run = (text) => interpretCommand(text, ctx);

describe('dates', () => {
  it.each([
    ['today', '2026-03-11'], ['tomorrow', '2026-03-12'], ['friday', '2026-03-13'], ['wednesday', '2026-03-18'], ['next friday', '2026-03-20'], ['next monday', '2026-03-16'],
    ['in 3 days', '2026-03-14'], ['2 weeks', '2026-03-25'], ['next month', '2026-04-11'], ['end of month', '2026-03-31'], ['march 5', '2027-03-05'], ['5th april', '2026-04-05'],
    ['dec 25, 2028', '2028-12-25'], ['2026-07-01', '2026-07-01'], ['february 30', null], ['someday', null],
  ])('%s → %s', (phrase, date) => expect(parseDatePhrase(phrase, today)).toBe(date));
  it('stays inside short months', () => expect(parseDatePhrase('next month', '2026-01-31')).toBe('2026-02-28'));
});

describe('commands', () => {
  it.each([
    ['Create a page called Sprint planning', 'create_page', { title: 'Sprint planning', mode: 'Personal' }],
    ['create page "Work Log" in study mode', 'create_page', { title: 'Work Log', mode: 'Study' }],
    ['new note about the team’s goals', 'create_page', { title: 'the team’s goals' }],
    ["Create a page called Mum's recipes", 'create_page', { title: "Mum's recipes" }],
    ['Create a page called Work Log', 'create_page', { title: 'Work Log', mode: 'Personal' }],
    ['add a deadline Launch site on Friday', 'create_deadline', { title: 'Launch site', due_date: '2026-03-13' }],
    ['add deadline Submit thesis for next Friday in Study', 'create_deadline', { title: 'Submit thesis', due_date: '2026-03-20', mode: 'Study' }],
    ['create a deadline called "Friday report" due tomorrow', 'create_deadline', { title: 'Friday report', due_date: '2026-03-12' }],
    ['add task buy milk', 'add_task', { content: 'buy milk' }],
    ['switch to work mode', 'switch_mode', { mode: 'Work' }],
    ['switch to project', 'switch_mode', { mode: 'Projects' }],
    ['year 2 mode', 'switch_mode', { mode: 'Year 2' }],
    ['create page Lab notes in c.s. lab', 'create_page', { title: 'Lab notes', mode: 'C.S. lab' }],
    ['find notes about budget', 'search_content', { query: 'budget' }],
    ['search for quarterly review', 'search_content', { query: 'quarterly review' }],
  ])('%s', (text, intent, parameters) => expect(run(text)).toMatchObject({ ok: true, intent, clarificationNeeded: false, parameters }));

  it.each([
    ['show my automations', 'navigate_automations'], ['go home', undefined], ['open automations', 'navigate_automations'], ['show insights', 'view_analytics'], ['open settings', 'navigate_settings'],
  ])('%s', (text, intent) => expect(run(text).intent).toBe(intent ?? 'unsupported'));

  it('asks for what is missing instead of guessing', () => {
    expect(run('create a page')).toMatchObject({ clarificationNeeded: true });
    expect(run('add a deadline Launch site')).toMatchObject({ clarificationNeeded: true, parameters: { title: 'Launch site' } });
  });

  it('only deletes something it can identify with certainty, and always asks first', () => {
    expect(run('delete page budget').ok).toBe(false);
    expect(run('delete page nothing like it').ok).toBe(false);
    expect(run('delete page a')).toMatchObject({ pageId: 'p4', requiresConfirmation: true });
    expect(run('delete page work log')).toMatchObject({ pageId: 'p1', requiresConfirmation: true, destructive: true });
    expect(run('delete the deadline launch')).toMatchObject({ deadlineId: 'd1', requiresConfirmation: true });
  });

  it('confirms before running a recipe', () => {
    expect(run('run morning setup')).toMatchObject({ recipeId: 'r1', requiresConfirmation: true });
  });

  it('declines anything else', () => expect(run('order me a pizza').ok).toBe(false));
});

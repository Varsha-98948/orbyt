import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { block, expect, newPage, saved, test } from './support'

const ANSWER = '<h2>Mitosis</h2><p>One cell becomes <strong>two</strong>.</p><ol><li>Prophase</li><li>Metaphase</li></ol><table><tr><th>Kind</th><th>Cells</th></tr><tr><td>Mitosis</td><td>2</td></tr></table>'
/** What a browser sends when someone pastes or drops, without needing the real clipboard. */
const send = (page: Page, on: string, kind: 'paste' | 'drop', parts: Record<string, string>) =>
  page.locator(on).evaluate((el, { kind, parts }) => {
    const data = new DataTransfer()
    for (const [type, value] of Object.entries(parts)) data.setData(type, value)
    el.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  }, { kind, parts })
const lines = (page: Page) => page.locator('textarea[data-block]').evaluateAll((all) => all.map((t) => (t as HTMLTextAreaElement).value))

test('an answer pasted into a page keeps its shape', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Paste')
  await block(page).click()
  await send(page, 'textarea[data-block]', 'paste', { 'text/html': ANSWER, 'text/plain': 'x' })
  await expect.poll(() => lines(page)).toEqual(['Mitosis', 'One cell becomes two.', 'Prophase', 'Metaphase', 'Kind     Cells\n───────  ─────\nMitosis  2'])
  await expect(page.locator('.block-heading-2, .block-numbered_list')).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect.poll(() => lines(page)).toEqual([''])
})

test('the notepad beside ChatGPT adds answers to the page and can take them back', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  // The window that stays on top is out of reach for tests, so this uses the ordinary one.
  await page.addInitScript(() => { delete (window as unknown as Record<string, unknown>).documentPictureInPicture })
  await page.reload()
  await newPage(page, 'Study notes')
  await block(page).fill('My own line')
  await saved(page)
  const [pad] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Study with ChatGPT' }).click()])
  const problems: string[] = []
  pad.on('pageerror', (e) => problems.push(e.message))
  await expect(pad.getByRole('heading', { name: 'Study notes' })).toBeVisible()
  await expect(pad.getByText('My own line')).toBeVisible()
  // It is dressed like the rest of Orbyt.
  expect(await pad.locator('.pad').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')

  await send(pad, '.pad', 'paste', { 'text/html': ANSWER, 'text/plain': 'x' })
  await expect(pad.getByRole('status').last()).toContainText('Added 5 blocks')
  await expect.poll(() => lines(page)).toHaveLength(6)
  await send(pad, '.pad', 'drop', { 'text/plain': '- **dropped**' })
  await expect.poll(async () => (await lines(page)).at(-1)).toBe('dropped')
  const { violations } = await new AxeBuilder({ page: pad }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  await pad.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await lines(page)).at(-1)).toContain('Mitosis  2')
  await pad.getByLabel('Your own note').fill('Ask about meiosis')
  await pad.keyboard.press('Enter')
  await expect.poll(async () => (await lines(page)).at(-1)).toBe('Ask about meiosis')
  await saved(page)
  await page.reload()
  await expect.poll(async () => (await lines(page)).at(-1)).toBe('Ask about meiosis')
  expect(problems).toEqual([])
})

test('a question opens ChatGPT with it', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await context.route('https://chatgpt.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'ChatGPT' }))
  await page.addInitScript(() => { delete (window as unknown as Record<string, unknown>).documentPictureInPicture })
  await page.reload()
  await newPage(page, 'Questions')
  await saved(page)
  const [pad] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Study with ChatGPT' }).click()])
  await pad.getByLabel('Ask ChatGPT').fill('What is osmosis?')
  const [chat] = await Promise.all([context.waitForEvent('page'), pad.keyboard.press('Enter')])
  await chat.waitForURL(/chatgpt\.com/)
  expect(new URL(chat.url()).searchParams.get('q')).toBe('What is osmosis?')
})

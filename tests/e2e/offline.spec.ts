import AxeBuilder from '@axe-core/playwright'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { PASSWORD, block, expect, newPage, saved, signUp, test, withBar } from './support'

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
/** The editor is fetched in the background a moment after Orbyt opens. */
const editorIsHere = (page: Page) => page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /PageScreen.*\.js/.test(r.name)))
const pill = (page: Page) => page.locator('.sync-status')
const addDeadline = async (page: Page, title: string, date: string) => {
  await page.keyboard.press('Alt+d')
  await page.getByRole('dialog').getByLabel('What is due?').fill(title)
  await page.getByRole('dialog').getByLabel('Date').fill(date)
  await page.getByRole('dialog').getByRole('button', { name: 'Add deadline' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
async function elsewhere(browser: Browser, email: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await withBar(page, 'left')
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('.home-board')).toBeVisible()
  return page
}

test('work done without a connection is kept, shown as such, and arrives afterwards', async ({ page, email, context, browser }) => {
  await editorIsHere(page)
  await context.setOffline(true)
  await newPage(page, 'On the train')
  await expect(pill(page)).toBeVisible()
  await block(page).fill('Written in a tunnel')
  await expect(page.locator('.save-status')).toHaveText('On this device')
  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const { cut, title } = await page.evaluate(() => ({
      cut: [...document.querySelectorAll('.topbar button, .topbar a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && (r.left < 0 || r.right > innerWidth) }).map((e) => e.getAttribute('aria-label') || e.textContent),
      title: document.querySelector('.crumbs li:last-child')!.getBoundingClientRect().width,
    }))
    expect(cut, `at ${width}`).toEqual([])
    expect(title, `title at ${width}`).toBeGreaterThan(40)
  }
  await addDeadline(page, 'Essay', '2027-02-01')
  await pill(page).click()
  const list = page.getByRole('dialog', { name: 'Saved on this device' })
  await expect(list).toContainText('New page “On the train”')
  await expect(list).toContainText('Text on “On the train”')
  await expect(list).toContainText('Deadline “Essay”')
  const { violations } = await new AxeBuilder({ page }).include('dialog').withTags(WCAG).analyze()
  expect(violations).toEqual([])
  await page.keyboard.press('Escape')

  await context.setOffline(false)
  await expect(pill(page)).toHaveCount(0)
  await saved(page)
  const other = await elsewhere(browser, email)
  await other.goto('/pages')
  await expect(other.locator('main').getByRole('link', { name: /On the train/ })).toHaveCount(1)
  await other.locator('main').getByRole('link', { name: /On the train/ }).click()
  await expect(block(other)).toHaveValue('Written in a tunnel')
  await other.goto('/')
  await expect(other.locator('main').getByText('Essay').first()).toBeVisible()
  await other.context().close()
})

test('changes outlive the tab they were made in', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Diary')
  await block(page).fill('before')
  await saved(page)
  await context.setOffline(true)
  await block(page).fill('after')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'offline')
  await newPage(page, 'Quokka')
  await block(page).fill('quokka text')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'offline')
  await page.close()
  await context.setOffline(false)

  const next = await context.newPage()
  await next.goto('/')
  await expect(next.getByRole('status').getByText('Everything is synced').first()).toBeAttached()
  await expect(pill(next)).toHaveCount(0)
  // From the server alone: nothing is left on the device.
  expect(await next.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('orbyt-outbox')
    open.onsuccess = () => { const r = open.result.transaction('operations').objectStore('operations').count(); r.onsuccess = () => resolve(r.result) }
  }))).toBe(0)
  for (const [title, text] of [['Diary', 'after'], ['Quokka', 'quokka text']]) {
    await next.goto('/pages')
    await next.locator('main').getByRole('link', { name: new RegExp(title) }).click()
    await expect(block(next)).toHaveValue(text)
  }
})

test('a change whose answer was lost happens once', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  let lost = 0
  await context.route('**/api/workspace/deadlines', async (route) => {
    if (route.request().method() !== 'POST' || lost) return route.continue()
    lost++
    await route.fetch()
    await route.abort()
  })
  await addDeadline(page, 'Only once', '2027-02-01')
  await expect(page.getByText('Saved on this device. It syncs')).toBeVisible()
  await expect(pill(page)).toHaveCount(0, { timeout: 15_000 })
  expect(lost).toBe(1)
  await page.reload()
  await expect(page.locator('.home-board')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.getByRole('dialog').getByRole('combobox').fill('Only once')
  await expect(page.getByRole('option', { name: /Only once/ })).toHaveCount(1)
})

test('a change that something newer stands against is left to the person', async ({ page, email, context, browser }) => {
  await newPage(page, 'Plan')
  await saved(page)
  const rename = async (p: Page, title: string) => { await p.getByLabel('Page title').fill(title); await p.getByLabel('Page title').press('Enter') }
  const other = await elsewhere(browser, email)
  await other.goto(page.url())
  await context.setOffline(true)
  await rename(page, 'My plan')
  await expect(pill(page)).toBeVisible()
  await rename(other, 'Their plan')
  await expect(other).toHaveTitle(/Their plan/)
  await other.reload()
  await expect(other.getByLabel('Page title')).toHaveValue('Their plan')

  await context.setOffline(false)
  await expect(pill(page)).toHaveText('1 needs a look')
  await other.reload()
  await expect(other.getByLabel('Page title')).toHaveValue('Their plan')
  await pill(page).click()
  await expect(page.getByRole('dialog')).toContainText('Yours: My plan')
  await expect(page.getByRole('dialog')).toContainText('In the cloud: Their plan')
  await page.getByRole('button', { name: 'Use mine' }).click()
  await expect(page.getByRole('dialog')).toContainText('Everything is in the cloud.')
  await other.reload()
  await expect(other.getByLabel('Page title')).toHaveValue('My plan')
  await other.context().close()
})

test('what one person left waiting is never sent or shown for another', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await editorIsHere(page)
  await context.setOffline(true)
  await newPage(page, 'Private thought')
  await expect(pill(page)).toBeVisible()
  await page.close()
  await context.setOffline(false)
  await context.clearCookies()
  const next = await context.newPage()
  await withBar(next, 'left')
  await signUp(next)
  await expect(pill(next)).toHaveCount(0)
  await next.goto('/pages')
  await expect(next.locator('main').getByRole('link').first()).toBeVisible()
  await expect(next.getByText('Private thought')).toHaveCount(0)
})

test('without a connection at the start there is still somewhere to write', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  // The website itself has to load, so only what is behind it is away. The desktop app brings its own files.
  const away = async (c: BrowserContext) => { await c.route(/\/api\/|:5198\//, (r) => r.abort()) }
  await away(context)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'You’re offline, Asha' })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('A note for later').fill('Idea\n- one\n- two')
  await page.getByRole('button', { name: 'Save on this device' }).click()
  await expect(page.getByRole('listitem')).toContainText('New page “Idea”')
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([])
  await context.unroute(/\/api\/|:5198\//)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Everything is synced').last()).toBeVisible({ timeout: 15_000 })
  await page.goto('/pages')
  await page.locator('main').getByRole('link', { name: /Idea/ }).click()
  await expect(block(page, 1)).toHaveValue('two')
})

import { expect, test as base, type Page } from '@playwright/test'

export const PASSWORD = 'correct horse battery'
let n = 0
export const newEmail = () => `user-${process.pid}-${Date.now()}-${n++}@example.com`

export async function signUp(page: Page, email = newEmail()) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill('Asha Rao')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome to Orbyt' })).toBeVisible({ timeout: 20_000 }) // Many sign-ups share one small local server.
  return email
}

export async function newPage(page: Page, title: string) {
  await page.getByRole('banner').getByRole('button', { name: 'New page' }).click()
  await page.getByLabel('Title', { exact: true }).fill(title)
  await page.getByRole('button', { name: 'Create page' }).click()
  await expect(page.getByLabel('Page title')).toHaveValue(title)
  await expect(block(page)).toBeVisible()
}

export const block = (page: Page, index = 0) => page.locator('textarea[data-block]').nth(index)
export const saved = (page: Page) => expect(page.locator('.save-status')).toHaveAttribute('data-state', 'saved')
export const openFromSidebar = (page: Page, title: string) => page.getByRole('complementary', { name: 'Sidebar' }).getByRole('link', { name: title }).first().click()

/** A signed-in user of their own for each test. Any page error fails the test. */
export const test = base.extend<{ email: string }>({
  email: async ({ page }, provide) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|React|Minified/.test(m.text())) errors.push(m.text()) })
    const email = await signUp(page)
    // Several modes, as most people will have.
    await page.request.post('/__test/modes', { data: { email } })
    await page.reload()
    await expect(page.getByRole('radio', { name: 'Study', includeHidden: true })).toBeAttached()
    await provide(email)
    expect(errors).toEqual([])
  },
})
export { expect }

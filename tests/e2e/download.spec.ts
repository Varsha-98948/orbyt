import AxeBuilder from '@axe-core/playwright'
import { expect, test } from './support'

const url = 'https://github.com/someone/orbyt/releases/download/v1.2.0/Orbyt_1.2.0_x64-setup.exe'
const release = {
  version: '1.2.0', publishedAt: '2027-01-05T10:00:00Z', page: 'https://github.com/someone/orbyt/releases/tag/v1.2.0',
  notes: '## New\n- Works **offline**\n- <img src=x onerror=alert(1)>', windows: { url, name: 'Orbyt_1.2.0_x64-setup.exe', size: 4_600_000, sha256: 'a'.repeat(64) },
}

test('the desktop app is offered only once there is an installer', async ({ page, baseURL }) => {
  // Answered here rather than by the shared server, which other tests use at the same time.
  let answer: object = { ok: true, known: true, release: null }
  await page.route('**/api/download', (r) => r.fulfill({ json: answer }))
  await page.goto('/')
  await page.getByRole('link', { name: 'Orbyt for Windows' }).click()
  await expect(page).toHaveURL('/download')
  await expect(page.getByText('Desktop app coming soon')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download for Windows' })).toHaveCount(0)

  answer = { ok: true, known: false, release: null }
  await page.reload()
  await expect(page.getByText('can’t be checked right now')).toBeVisible()

  answer = { ok: true, known: true, release }
  await page.reload()
  await expect(page.getByRole('link', { name: 'Download for Windows' })).toHaveAttribute('href', url)
  await expect(page.getByRole('main')).toContainText('Version 1.2.0')
  await expect(page.getByRole('listitem').filter({ hasText: 'Works offline' })).toBeVisible()
  await expect(page.locator('main img')).toHaveCount(0)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([])
  for (const width of [360, 820]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.getByRole('link', { name: 'Use it in your browser' }).click()
  await expect(page).toHaveURL(baseURL + '/')
})

test('the desktop app can be found from inside Orbyt', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('complementary', { name: 'Sidebar' }).getByRole('button', { name: /Asha Rao/ }).click()
  await page.getByRole('menuitem', { name: 'Get the desktop app' }).click()
  await expect(page.getByRole('heading', { name: 'Orbyt for Windows' })).toBeVisible()
})

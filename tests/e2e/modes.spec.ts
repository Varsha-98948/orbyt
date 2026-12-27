import { expect, newPage, openFromSidebar, saved, signUp, test } from './support'
import { test as plain } from '@playwright/test'

plain('a new workspace has Personal, and one press adds another mode', async ({ page }) => {
  await signUp(page)
  const modes = page.getByRole('complementary', { name: 'Sidebar' }).getByRole('group', { name: 'Mode' }).getByRole('radio')
  await expect(modes).toHaveCount(1)
  await page.getByRole('button', { name: /^College/ }).click()
  await expect(modes).toHaveCount(2)
  await expect(page.getByRole('radio', { name: 'Personal' })).toBeChecked()
  await expect(page.getByRole('button', { name: /^College/ })).toBeDisabled()
})

test('a mode can be made, renamed with its pages, and deleted into Personal', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('button', { name: 'Add a mode' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Band')
  await dialog.getByRole('radio', { name: 'Coral' }).check()
  await dialog.getByRole('radio', { name: 'Comet' }).check()
  await dialog.getByRole('button', { name: 'Create mode' }).click()
  await expect(page.getByRole('radio', { name: 'Band', exact: true })).toBeChecked()
  await expect(page.locator('html')).toHaveAttribute('data-tone', 'coral')
  await newPage(page, 'Set list')
  await saved(page)

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Edit Band' }).click()
  await dialog.getByLabel('Name').fill('study')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/already/i)
  await dialog.getByLabel('Name').fill('Choir')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('radio', { name: 'Choir' })).toBeChecked()
  await expect(page.getByRole('complementary', { name: 'Sidebar' }).getByRole('link', { name: 'Set list' })).toBeVisible()

  await page.getByRole('button', { name: 'Edit Choir' }).click()
  await expect(dialog).toContainText('one item moves to Personal')
  await dialog.getByRole('button', { name: 'Delete mode' }).click({ delay: 1100 })
  await expect(page.getByRole('radio', { name: 'Choir' })).toHaveCount(0)
  await page.getByRole('radio', { name: 'Personal' }).check()
  await openFromSidebar(page, 'Set list')
  await expect(page.getByLabel('Page title')).toHaveValue('Set list')

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Edit Personal' }).click()
  await expect(dialog.getByLabel('Name')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Delete mode' })).toHaveCount(0)
})

test('modes keep the order they are put in', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.goto('/settings')
  const names = () => page.locator('.mode-list strong').allTextContents()
  await expect.poll(names).toHaveLength(4)
  const before = await names()
  await page.getByRole('button', { name: `Move ${before[1]} up` }).click()
  await expect.poll(names).toEqual([before[1], before[0], ...before.slice(2)])
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect.poll(names).toEqual([before[1], before[0], ...before.slice(2)])
})

test('a press while a theme is still opening is not lost', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.goto('/settings')
  const spots = []
  for (const name of ['Aurora', 'Deep', 'Contour', 'Horizon']) {
    const box = (await page.locator('.look', { has: page.getByRole('radio', { name }) }).boundingBox())!
    spots.push([name.toLowerCase(), box.x + box.width / 2, box.y + 40] as const)
  }
  for (const [look, x, y] of spots) {
    await page.mouse.click(x, y)
    await expect(page.locator('html')).toHaveAttribute('data-look', look, { timeout: 500 })
  }
})

test('a theme is chosen, drawn, and still there after a reload', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('button', { name: /Asha Rao/ }).click()
  await page.getByRole('menuitem', { name: 'Themes' }).click()
  const root = page.locator('html')
  for (const [name, id] of [['Aurora', 'aurora'], ['Deep', 'deep'], ['Contour', 'contour'], ['Phosphor', 'phosphor'], ['Press', 'press']]) {
    await page.getByRole('dialog').getByRole('radio', { name }).click({ force: true })
    await expect(root).toHaveAttribute('data-look', id)
    await expect(page.locator('.shell > .backdrop canvas')).toBeAttached()
    // Something is really drawn there: the sky looks different without it.
    const sky = () => page.screenshot({ clip: { x: 900, y: 70, width: 300, height: 90 } })
    await expect.poll(async () => {
      const shown = await sky()
      const hide = await page.addStyleTag({ content: '.backdrop canvas { visibility: hidden }' })
      const hidden = await sky()
      await hide.evaluate((el) => (el as unknown as Element).remove())
      return shown.equals(hidden)
    }).toBe(false)
  }
  await page.getByRole('dialog').getByRole('radio', { name: 'Light' }).click({ force: true })
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(root).toHaveAttribute('data-look', 'press')
  await expect(root).toHaveAttribute('data-theme', 'light')
})

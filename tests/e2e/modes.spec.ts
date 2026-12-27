import { expect, newPage, openFromSidebar, pickLook, saved, signUp, test, withBar } from './support'
import { test as plain } from '@playwright/test'

plain('a new workspace has Personal, and asks before it adds another mode', async ({ page }) => {
  await withBar(page, 'left')
  await signUp(page)
  const modes = page.getByRole('complementary', { name: 'Sidebar' }).getByRole('group', { name: 'Mode' }).getByRole('radio')
  // Personal, and what friends share.
  await expect(modes).toHaveCount(2)
  await page.getByRole('button', { name: 'Add a mode', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'College' }).click()
  await page.getByRole('button', { name: 'Create mode' }).click()
  const question = page.getByRole('dialog', { name: 'Add College?' })
  await question.getByRole('button', { name: 'Not now' }).click()
  await expect(modes).toHaveCount(2)
  await page.getByRole('button', { name: 'Create mode' }).click()
  await question.getByRole('button', { name: 'Add College' }).click()
  await expect(modes).toHaveCount(3)
  await expect(page.getByRole('radio', { name: 'College' })).toBeChecked()
})

test('a mode can be made, renamed with its pages, and deleted into Personal', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('button', { name: 'Add a mode', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Band')
  // Without force, so that the sheet has stopped moving first.
  await dialog.getByTitle('Coral', { exact: true }).click()
  await expect(dialog.getByRole('radio', { name: 'Coral' })).toBeChecked()
  await dialog.getByLabel('Search emoji').fill('guitar')
  await dialog.getByRole('button', { name: 'guitar', exact: true }).click()
  await dialog.getByRole('button', { name: 'Create mode' }).click()
  await page.getByRole('button', { name: 'Add Band' }).click()
  await expect(page.getByRole('radio', { name: 'Band', exact: true })).toBeChecked()
  await expect(page.locator('html')).toHaveAttribute('data-tone', 'coral')
  await newPage(page, 'Set list')
  await saved(page)

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Edit Band' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('study')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/already/i)
  await dialog.getByLabel('Name', { exact: true }).fill('Choir')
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
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveCount(0)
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
  for (const name of ['Ink', 'Toon', 'Clay', 'Obsidian']) {
    // Every world is laid out differently, so the place is looked up while the last one is still opening.
    const art = page.locator('.look', { has: page.getByRole('radio', { name }) })
    await art.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const box = (await art.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + 40)
    await expect(page.locator('html')).toHaveAttribute('data-look', name.toLowerCase(), { timeout: 2000 })
  }
})

test('a theme is chosen, drawn, and still there after a reload', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('button', { name: /Asha Rao/ }).click()
  await page.getByRole('menuitem', { name: 'Make it yours' }).click()
  const root = page.locator('html')
  for (const [name, id] of [['Ink', 'ink'], ['Toon', 'toon'], ['Clay', 'clay'], ['Arcade', 'arcade'], ['Sketchbook', 'sketch'], ['Desktop', 'desktop'], ['Neon', 'neon']]) {
    await pickLook(page, name)
    await expect(root).toHaveAttribute('data-look', id)
    await expect(page.locator('.shell > .backdrop canvas')).toBeAttached()
    // Something is really drawn there: the sky looks different without it.
    const sky = () => page.screenshot({ clip: { x: 260, y: 60, width: 900, height: 80 } })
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
  await expect(root).toHaveAttribute('data-look', 'neon')
  await expect(root).toHaveAttribute('data-theme', 'light')
})

import { test as plain } from '@playwright/test'
import { expect, newPage, pickLook, saved, signUp, test } from './support'

plain('a new person is shown around, and the first steps tick themselves off', async ({ page }) => {
  await signUp(page)
  const started = page.getByRole('button', { name: /^Getting started/ })
  const progress = (n: number) => expect(started).toContainText(`${n}/5`)
  await progress(0)
  await started.click()
  await page.getByRole('button', { name: /one-minute tour/ }).click()
  const titles: string[] = []
  for (let i = 1; i <= 7; i++) {
    await expect(page.getByRole('img', { name: `Step ${i} of 7` })).toBeVisible()
    titles.push((await page.locator('#tour-title').textContent())!)
    await expect(page.locator('.tour-card')).toBeInViewport({ ratio: 1 })
    if (i < 7) await page.keyboard.press(i === 1 ? 'Enter' : 'ArrowRight')
  }
  expect(new Set(titles).size).toBe(7)
  // It ends with choosing a look.
  await page.getByRole('button', { name: 'Choose a look' }).last().click()
  await pickLook(page, 'Toon')
  await page.keyboard.press('Escape')
  await progress(2)
  await newPage(page, 'My first page')
  await saved(page)
  await page.goto('/')
  await progress(3)
  await page.reload()
  await progress(3)
})

test('help is found by words, and shows where things are', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Help' })
  await help.getByLabel('Search help').fill('toggle')
  await expect(help.locator('summary').first()).toBeVisible()
  await help.getByLabel('Search help').fill('friend')
  await expect(help.locator('summary').first()).toBeVisible()
  await help.getByLabel('Search help').fill('qqqq')
  await expect(help.getByText('Nothing about that yet')).toBeVisible()
  // Escape empties the search first, and then closes.
  await page.keyboard.press('Escape')
  await expect(help.getByLabel('Search help')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  // A question mark in a sentence is only a question mark.
  await newPage(page, 'Why')
  await page.locator('textarea[data-block]').first().click()
  await page.keyboard.type('Why?')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Help' }).first().click()
  await expect(help).toBeVisible()
})

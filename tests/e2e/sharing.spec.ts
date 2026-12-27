import type { Page } from '@playwright/test'
import { PASSWORD, block, expect, newEmail, newPage, saved, signUp, test } from './support'

async function confirmEmail(page: Page, email: string) {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByLabel('Code from the email')).toBeVisible()
  const { mails } = await (await page.request.get(`/__test/mail?to=${email}`)).json()
  await page.getByLabel('Code from the email').fill(mails.find((m: { kind: string }) => m.kind === 'Code').otp)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText(`${email}, confirmed`)).toBeVisible()
}

test('two people write on one page, and access can be narrowed and taken away', async ({ page, email, browser }) => {
  test.setTimeout(60_000)
  expect(email).toBeTruthy()
  const guest = await (await browser.newContext()).newPage()
  const address = await signUp(guest)
  await newPage(page, 'Biology revision')
  await block(page).fill('Cells')
  await saved(page)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Friend’s email').fill(address)
  await dialog.getByRole('button', { name: 'Invite' }).click()
  await expect(dialog.getByRole('list', { name: 'People with access' })).toContainText(address)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Shared', exact: true })).toBeVisible()

  // Not before the address is known to be theirs.
  await guest.goto(page.url())
  await expect(guest.getByText('confirm that address', { exact: false })).toBeVisible()
  await confirmEmail(guest, address)
  await guest.goto(page.url())
  await expect(block(guest)).toHaveValue('Cells')
  await expect(guest.getByText('Asha Rao’s page', { exact: false })).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)

  // What one writes, the other sees without doing anything.
  await block(guest).fill('Cells divide')
  await saved(guest)
  await page.bringToFront()
  await page.mouse.move(300, 300)
  await expect(block(page)).toHaveValue('Cells divide', { timeout: 15_000 })

  await page.getByRole('button', { name: 'Shared', exact: true }).click()
  await dialog.getByLabel(`What ${address} can do`).selectOption('view')
  await expect(dialog.getByLabel(`What ${address} can do`)).toHaveValue('view')
  await guest.reload()
  await expect(guest.getByText('Read only')).toBeVisible()
  await expect(block(guest)).toHaveCount(0)
  await expect(guest.getByRole('main')).toContainText('Cells divide')

  // A copy is the guest’s own.
  await guest.getByRole('button', { name: 'Page actions' }).click()
  await guest.getByRole('menuitem', { name: 'Save a copy' }).click()
  await expect(guest.getByLabel('Page title')).toHaveValue('Biology revision')
  await expect(block(guest)).toHaveValue('Cells divide')

  await dialog.getByRole('button', { name: `Remove ${address}` }).click()
  await expect(dialog.getByRole('list', { name: 'People with access' })).toHaveCount(0)
  await guest.goto(page.url())
  await expect(guest.getByRole('heading', { name: 'This page isn’t available' })).toBeVisible()
})

test('a private link opens for anyone, can be kept, and stops when it is turned off', async ({ page, email, browser }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Formula sheet')
  await block(page).click()
  await page.keyboard.type('# Motion')
  await page.keyboard.press('Enter')
  await page.keyboard.type('v = u + at')
  await saved(page)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByRole('switch', { name: /Anyone with the link/ }).click()
  const link = await page.getByLabel('Link to this page').inputValue()

  const visitor = await (await browser.newContext()).newPage()
  await visitor.goto(link)
  await expect(visitor.getByRole('heading', { name: 'Formula sheet' })).toBeVisible()
  await expect(visitor.getByRole('heading', { name: 'Motion' })).toBeVisible()
  await expect(visitor.getByText('v = u + at')).toBeVisible()
  await expect(visitor.getByRole('textbox')).toHaveCount(0)
  // Kept through making an account.
  await visitor.getByRole('button', { name: /^Save a copy/ }).click()
  await visitor.getByRole('button', { name: 'Create an account' }).click()
  await visitor.getByLabel('Name').fill('Ravi')
  await visitor.getByLabel('Email').fill(newEmail())
  await visitor.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await visitor.getByRole('button', { name: 'Create account' }).click()
  await expect(visitor.getByLabel('Page title')).toHaveValue('Formula sheet', { timeout: 20_000 })
  await expect(block(visitor, 1)).toHaveValue('v = u + at')

  await page.getByRole('switch', { name: /Anyone with the link/ }).click()
  await expect(page.getByLabel('Link to this page')).toHaveCount(0)
  await visitor.goto(link)
  await expect(visitor.getByRole('heading', { name: 'This link doesn’t open anything' })).toBeVisible()
})

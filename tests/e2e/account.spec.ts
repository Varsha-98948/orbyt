import { PASSWORD, block, expect, newPage, saved, signUp, test } from './support'
import { test as plain } from '@playwright/test'

plain('a visitor without a session sees the sign-in screen and gets nothing from the API', async ({ page, request }) => {
  await page.goto('/pages')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  expect((await request.get('/api/workspace/bootstrap')).status()).toBe(401)
})

test('sign up, reload, sign out and sign in again', async ({ page, email }) => {
  await page.getByRole('button', { name: /^Getting started/ }).click()
  await page.getByRole('button', { name: 'Hide this' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome to Orbyt' })).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  // The welcome is not shown twice.
  await expect(page.getByRole('heading', { name: 'Welcome to Orbyt' })).toBeHidden()

  await page.getByRole('button', { name: /Asha Rao/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('That email and password don’t match.')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
})

test('a forgotten password can be replaced once, and an old link says so', async ({ page, email, browser }) => {
  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Forgot your password?' }).click()
  await other.getByLabel('Email').fill(email)
  await other.getByRole('button', { name: 'Send link' }).click()
  await expect(other.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  const { mails } = await (await page.request.get(`/__test/mail?to=${email}`)).json()
  const link = mails.find((m: { kind: string }) => m.kind === 'Password reset').url
  await other.goto(link)
  await expect(other.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  expect(other.url()).not.toContain('token')
  await other.getByLabel('New password', { exact: true }).fill('another password')
  await other.getByLabel('Repeat the new password').fill('another passwor')
  await other.getByRole('button', { name: 'Save new password' }).click()
  await expect(other.getByRole('alert')).toContainText('don’t match')
  await other.getByLabel('Repeat the new password').fill('another password')
  await other.getByRole('button', { name: 'Save new password' }).click()
  await expect(other.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await other.getByRole('button', { name: 'Continue' }).click()
  await other.getByLabel('Email').fill(email)
  await other.getByLabel('Password', { exact: true }).fill('another password')
  await other.getByRole('button', { name: 'Sign in' }).click()
  await expect(other.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  await other.goto(link)
  await expect(other.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
})

test('the email address is confirmed with a code', async ({ page, email }) => {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('Code from the email').fill('000000')
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('alert')).toHaveText('That code isn’t right.')
  const { mails } = await (await page.request.get(`/__test/mail?to=${email}`)).json()
  await page.getByLabel('Code from the email').fill(mails.find((m: { kind: string }) => m.kind === 'Code').otp)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText(`${email}, confirmed`)).toBeVisible()
})

test('the password can be changed in settings', async ({ page, email }) => {
  await page.goto('/settings')
  await page.getByLabel('Current password').fill('not it at all')
  await page.getByLabel('New password', { exact: true }).fill('a longer password')
  await page.getByLabel('Repeat new password').fill('a longer password')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('alert')).toHaveText('Your current password isn’t right.')
  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('Password changed.', { exact: false }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Asha Rao')
  expect(email).toBeTruthy()
})

test('when a session ends, unsaved text survives signing in again', async ({ page, email }) => {
  await newPage(page, 'Draft')
  await saved(page)
  await page.request.post('/__test/end-sessions', { data: { email } })
  // Make the server refuse the token that is still held, as it would after it expired.
  let refuse = true
  await page.route('**/api/workspace/**', (r) => (refuse ? r.fulfill({ status: 401, json: { ok: false, code: 'unauthorized', error: 'x' } }) : r.continue()))
  await block(page).fill('Written while signed out')
  await expect(page.getByRole('dialog', { name: 'Sign in again' })).toBeVisible()
  refuse = false
  await page.getByRole('dialog').getByLabel('Password').fill(PASSWORD)
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(block(page)).toHaveValue('Written while signed out')
  await saved(page)
  await page.reload()
  await expect(block(page)).toHaveValue('Written while signed out')
})

test('one person cannot open another person’s page', async ({ page, email, browser }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Private')
  await block(page).fill('secret words')
  await saved(page)
  const url = page.url()
  const other = await (await browser.newContext()).newPage()
  await signUp(other)
  await other.goto(url)
  await expect(other.getByRole('heading', { name: 'This page isn’t available' })).toBeVisible()
  await other.keyboard.press('Control+k')
  await other.getByRole('dialog').getByRole('combobox').fill('secret')
  await expect(other.getByText('Nothing matches “secret”', { exact: false })).toBeVisible()
})

test('deleting the workspace data needs its name and leaves an empty workspace', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Soon gone')
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Delete data' }).click()
  const button = page.getByRole('button', { name: 'Delete everything' })
  await expect(button).toBeDisabled()
  const name = await page.locator('.settings').getByLabel('Workspace name').inputValue()
  await page.getByRole('dialog').getByRole('textbox').fill('something else')
  await expect(button).toBeDisabled()
  await page.getByRole('dialog').getByRole('textbox').fill(name)
  await button.click({ delay: 1100 })
  await expect(page.getByText('Your workspace is empty').first()).toBeVisible()
  await page.goto('/pages')
  await expect(page.getByRole('main').getByRole('link', { name: /Soon gone/ })).toHaveCount(0)
})

test('opening Orbyt survives a short outage, and offers a way out of a long one', async ({ page, email }) => {
  expect(email).toBeTruthy()
  let failures = 2
  await page.route('**/api/workspace/bootstrap**', (r) => (failures-- > 0 ? r.fulfill({ status: 503, json: { ok: false, error: 'Orbyt is temporarily unavailable.' } }) : r.continue()))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  failures = 99
  await page.reload()
  await expect(page.getByText('Orbyt is temporarily unavailable.')).toBeVisible({ timeout: 12_000 })
  failures = 0
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
})

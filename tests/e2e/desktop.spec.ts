import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'
import { desktopCsp } from '../../scripts/desktop-csp.mjs'
import { PASSWORD, block, newEmail } from './support'

/**
 * The interface of the desktop app, from its own origin and under its own security policy. The window around it is
 * the only part that is not real: its five commands are answered here, by SQLite, with the statements of outbox.rs.
 */
const FILES = path.resolve(import.meta.dirname, '../../test-results/.desktop')
const HOME = 'https://tauri.localhost/'
const rust = readFileSync(path.resolve(import.meta.dirname, '../../src-tauri/src/outbox.rs'), 'utf8').split('#[cfg(test)]')[0]
const sql = (start: string) => rust.match(new RegExp(`"(${start}[^"]*)"`))![1]
const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', html: 'text/html' }

class Computer {
  db = new DatabaseSync(':memory:')
  constructor() { this.db.exec(sql('PRAGMA')) }
  run(command: string, a: Record<string, string | number | null>) {
    switch (command) {
      case 'outbox_all': return this.db.prepare(sql('SELECT body FROM operations')).all(a.user).map((r) => r.body)
      case 'outbox_put': return void this.db.prepare(sql('INSERT INTO operations')).run(a.user, a.id, a.position, a.body)
      case 'outbox_remove': return void this.db.prepare(sql('DELETE FROM operations')).run(a.user, a.id)
      case 'account_get': return this.db.prepare(sql('SELECT body FROM account')).get()?.body ?? null
      case 'account_set': return void (a.body === null ? this.db.prepare(sql('DELETE FROM account')).run() : this.db.prepare(sql('INSERT INTO account')).run(a.body))
    }
    throw new Error(`The desktop app has no command called ${command}`)
  }
  count = () => (this.db.prepare('SELECT COUNT(*) AS n FROM operations').get() as { n: number }).n
}

const test = base.extend<{ computer: Computer; start: () => Promise<Page>; away: (yes: boolean) => Promise<void> }>({
  computer: async ({ context }, provide) => {
    const computer = new Computer()
    await context.grantPermissions(['local-network-access'], { origin: HOME }).catch(() => {})
    await context.exposeFunction('orbytCommand', (command: string, args: Record<string, string>) => computer.run(command, args))
    await context.addInitScript(() => Object.assign(window, { __TAURI_INTERNALS__: { invoke: (c: string, a: object) => (window as unknown as { orbytCommand: (c: string, a: object) => unknown }).orbytCommand(c, a) } }))
    await context.route(`${HOME}**`, (route) => {
      const { pathname } = new URL(route.request().url())
      const file = /\.\w+$/.test(pathname) ? pathname : '/index.html'
      return route.fulfill({ body: readFileSync(path.join(FILES, file)), contentType: TYPES[file.split('.').pop()!], headers: { 'Content-Security-Policy': desktopCsp(['http://localhost:4173', 'http://localhost:5198']) } })
    })
    await provide(computer)
  },
  start: async ({ context, computer }, provide) => {
    const errors: string[] = []
    await provide(async () => {
      expect(computer).toBeTruthy()
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|CORS/.test(m.text())) errors.push(m.text()) })
      await page.goto(HOME)
      return page
    })
    expect(errors).toEqual([])
  },
  away: async ({ context }, provide) => {
    const outside = /^http:\/\/localhost/
    await provide((yes) => (yes ? (context as BrowserContext).route(outside, (r) => r.abort()) : context.unroute(outside)))
  },
})

async function signUp(page: Page) {
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill('Asha Rao')
  await page.getByLabel('Email').fill(newEmail())
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('.home-board')).toBeVisible({ timeout: 20_000 })
}

test('signing in lasts, and pages are saved to the same cloud as the website', async ({ start, computer }) => {
  const page = await start()
  await expect(page.getByRole('link', { name: 'Orbyt for Windows' })).toHaveCount(0)
  await signUp(page)
  await page.getByRole('banner').getByRole('button', { name: 'New page' }).click()
  await page.getByLabel('Title', { exact: true }).fill('From the desktop')
  await page.getByRole('button', { name: 'Create page' }).click()
  await block(page).fill('Hello')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'saved')
  expect(computer.count()).toBe(0)
  await page.close()
  const again = await start()
  await expect(again.locator('.home-board')).toBeVisible()
  await again.keyboard.press('Control+k')
  await again.getByRole('option', { name: /From the desktop/ }).first().click()
  await expect(block(again)).toHaveValue('Hello')
  // What is handed to other people leads to the website, not into this window.
  await again.getByRole('button', { name: /^Share/ }).first().click()
  await again.getByRole('dialog').getByRole('switch').first().click()
  await expect(again.getByRole('dialog').locator('input[value^="http://localhost:4173/s/"]')).toBeVisible()
})

test('it opens without the website, keeps a note through a restart, and sends it later', async ({ start, computer, away }) => {
  const first = await start()
  await signUp(first)
  await first.close()
  await away(true)
  const offline = await start()
  await expect(offline.getByRole('heading', { name: 'You’re offline, Asha' })).toBeVisible({ timeout: 20_000 })
  await offline.getByLabel('A note for later').fill('Kept on the computer\nand sent later')
  await offline.getByRole('button', { name: 'Save on this device' }).click()
  await expect(offline.getByRole('listitem')).toContainText('Kept on the computer')
  expect(computer.count()).toBe(1)
  await offline.close()
  await away(false)
  const later = await start()
  await expect(later.locator('.home-board')).toBeVisible()
  await expect.poll(() => computer.count()).toBe(0)
  await later.keyboard.press('Control+k')
  await later.getByRole('option', { name: /Kept on the computer/ }).first().click()
  await expect(block(later)).toHaveValue('and sent later')
})

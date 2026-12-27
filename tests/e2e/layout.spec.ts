import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { block, expect, newPage, saved, test } from './support'

const SIZES = [
  ['large desktop', 1920, 1080], ['laptop', 1280, 720], ['tablet landscape', 1180, 820], ['tablet portrait', 768, 1024],
  ['phone portrait', 360, 740], ['phone landscape', 740, 360],
] as const
const ROUTES = ['/', '/pages', '/pages/map', '/automations', '/automations/history', '/insights', '/settings']

async function settled(page: Page) {
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.locator('.skeleton')).toHaveCount(0)
}

const FITS = [...SIZES.map((s) => [...s, 'horizon'] as const), ['phone in the widest type', 360, 740, 'phosphor'], ['phone in large type', 360, 740, 'press'], ['tablet in the widest type', 768, 1024, 'phosphor']] as const
for (const [name, width, height, look] of FITS) {
  test(`nothing is cut off: ${name}`, async ({ page, email }) => {
    expect(email).toBeTruthy()
    await page.evaluate((look) => localStorage.setItem('orbyt:look', look), look)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-look', look)
    await newPage(page, 'A page with a rather long title that has to fit on a small screen')
    await block(page).fill('Text')
    await saved(page)
    const pageUrl = new URL(page.url()).pathname
    await page.setViewportSize({ width, height })
    for (const route of [...ROUTES, pageUrl]) {
      await page.goto(route)
      await settled(page)
      const problems = await page.evaluate(() => {
        const out: string[] = []
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth - innerWidth}px too wide`)
        for (const el of document.querySelectorAll<HTMLElement>('header button, header a, main button, main a, main input, main select')) {
          if (!el.checkVisibility() || el.closest('.map, .tabs, .skip-link')) continue
          const r = el.getBoundingClientRect()
          if (r.width && (r.left < -1 || r.right > innerWidth + 1)) out.push(`${el.getAttribute('aria-label') ?? el.textContent} is outside the screen`)
        }
        return out
      })
      expect(problems, `${name} ${route}`).toEqual([])
      await expect(page.getByRole('banner').getByRole('button', { name: 'New page' }), route).toBeInViewport({ ratio: 1 })
    }
  })
}

test('a save problem does not push anything off a small screen', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await page.setViewportSize({ width: 360, height: 740 })
  await newPage(page, 'Trip')
  await saved(page)
  await context.setOffline(true)
  await block(page).fill('Offline')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'offline')
  await expect(page.getByRole('banner').getByRole('button', { name: 'New page' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('navigation', { name: 'Location' }).getByText('Trip')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeInViewport({ ratio: 1 })
})

test('the menu on a phone opens, navigates and closes', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Automations' }).click()
  await expect(page).toHaveURL('/automations')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('combobox')).toBeFocused()
})

const rules = async (page: Page, where: string) => {
  // The little pictures of the themes are decoration, and are misread when they are scrolled out of view.
  const { violations } = await new AxeBuilder({ page }).exclude('.look-art').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).slice(0, 4).join(' | ')}`), where).toEqual([])
}

for (const look of ['aurora', 'deep', 'contour', 'phosphor', 'press']) {
  test(`accessibility rules hold in ${look}, dark and light`, async ({ page, email }) => {
    test.setTimeout(90_000)
    expect(email).toBeTruthy()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await newPage(page, 'Accessible')
    await block(page).click()
    await page.keyboard.type('[] A task with https://example.com')
    await saved(page)
    const address = page.url()
    for (const theme of ['dark', 'light']) {
      await page.evaluate(([look, theme]) => { localStorage.setItem('orbyt:look', look); localStorage.setItem('orbyt:theme', theme) }, [look, theme])
      await page.goto(address)
      await expect(page.locator('html')).toHaveAttribute('data-look', look)
      await saved(page)
      await rules(page, `${theme} page`)
      for (const route of ['/', '/pages', '/insights', '/settings']) {
        await page.goto(route)
        await settled(page)
        await rules(page, `${theme} ${route}`)
      }
    }
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`accessibility rules hold on every screen and dialog (${scheme})`, async ({ page, email }) => {
    test.setTimeout(90_000)
    expect(email).toBeTruthy()
    // Measure colours at rest, not halfway through a transition.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate((theme) => localStorage.setItem('orbyt:theme', theme), scheme)
    await page.reload()
    const check = (where: string) => rules(page, where)
    await check('welcome')
    await newPage(page, 'Accessible')
    await block(page).click()
    await page.keyboard.type('[] A task with [[Start here]] and https://example.com')
    await saved(page)
    await check('page')
    await page.getByRole('button', { name: 'Page details' }).click()
    await page.getByRole('tab', { name: 'Details' }).click()
    await check('details')
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await page.getByRole('switch', { name: /Anyone with the link/ }).click()
    const link = await page.getByLabel('Link to this page').inputValue()
    await check('share')
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'Accessible' })).toBeVisible()
    await check('a private link')
    for (const route of ROUTES) {
      await page.goto(route)
      await settled(page)
      await check(route)
    }
    await page.getByRole('button', { name: 'Edit Study' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await check('mode')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    await check('menu')
    await page.getByRole('menuitem', { name: 'Themes' }).click()
    await check('themes')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+k')
    await page.getByRole('dialog').getByRole('combobox').fill('start')
    await expect(page.getByRole('dialog').getByRole('option').first()).toBeVisible()
    await check('search')
    await page.keyboard.press('Escape')
    await page.goto('/automations')
    await page.getByRole('button', { name: 'Use Weekly Planning Routine' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await check('recipe')
    await page.keyboard.press('Escape')
    await page.goto('/')
    await page.getByRole('button', { name: 'Customise', exact: true }).click()
    await check('customise')
    for (const mode of ['Work', 'Study', 'Projects']) {
      await page.goto('/')
      await page.getByRole('radio', { name: mode }).check()
      await check(mode)
    }
  })
}

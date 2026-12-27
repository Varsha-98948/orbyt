import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signUp } from './support'

/** The middle of a thing on the desk, once it has come to rest. */
async function rest(page: Page, kind: string) {
  const thing = page.locator(`.thing-${kind}`)
  await expect(thing).toHaveCSS('opacity', '1')
  let was = ''
  await expect.poll(async () => { const now = (await thing.getAttribute('style'))!; const same = now === was; was = now; return same }).toBe(true)
  const box = (await thing.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

for (const [where, width, height] of [['computer', 1280, 720], ['phone', 390, 844]] as const) {
  test(`things on the sign-in desk follow the hand and answer a press on a ${where}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const from = await rest(page, 'flash')
    const grip = { x: from.x - 40, y: from.y - 25 }
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x + 30, grip.y + 30, { steps: 6 })
    // Held still, so it is put down and not thrown.
    const held = await rest(page, 'flash')
    await page.mouse.up()
    expect(Math.abs(held.x - from.x - 30)).toBeLessThan(6)
    expect(Math.abs(held.y - from.y - 30)).toBeLessThan(6)
    const card = page.locator('.thing-flash')
    await expect(card).not.toHaveAttribute('data-on')
    await page.mouse.click(grip.x + 30, grip.y + 30)
    await expect(card).toHaveAttribute('data-on')
    // Going to another form leaves the desk as it is.
    await page.getByRole('button', { name: 'Create an account' }).click()
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await expect(card).toHaveAttribute('data-on')
  })
}

test('the desk has its own look, and the chosen theme is back after signing in', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('orbyt:look', 'arcade'); localStorage.setItem('orbyt:theme', 'dark') })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-look', 'paper')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await signUp(page)
  await expect(html).toHaveAttribute('data-look', 'arcade')
  await expect(html).toHaveAttribute('data-theme', 'dark')
})

const FORMS = [['Sign in', null], ['Create your account', 'Create an account'], ['Reset your password', 'Forgot your password?']] as const
for (const [width, height] of [[1280, 720], [768, 1024], [360, 640], [740, 360]]) {
  test(`every sign-in form can be read and reached at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const [heading, button] of FORMS) {
      await page.goto('/')
      if (button) await page.getByRole('button', { name: button }).click()
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), heading).toBeLessThanOrEqual(0)
      for (const control of await page.locator('main :is(input, button, a)').all()) {
        await control.scrollIntoViewIfNeeded()
        const box = (await control.boundingBox())!
        // Within a pixel: positions are fractions.
        expect.soft(box.x > -1 && box.y > -1 && box.x + box.width < width + 1 && box.y + box.height < height + 1, `${heading}: ${await control.evaluate((el) => el.outerHTML.slice(0, 90))}`).toBe(true)
      }
      // Colours are only what they are once everything has faded in.
      await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).slice(0, 4).join(' | ')}`), heading).toEqual([])
    }
  })
}

test('with reduced motion the desk stays still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const from = await rest(page, 'note')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 60, from.y + 40, { steps: 2 })
  await page.mouse.up()
  // It can still be moved, and stays where it was let go.
  const to = await rest(page, 'note')
  expect(Math.abs(to.x - from.x - 60)).toBeLessThan(4)
  expect(Math.abs(to.y - from.y - 40)).toBeLessThan(4)
})

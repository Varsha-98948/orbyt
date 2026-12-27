import type { Locator, Page } from '@playwright/test'
import { block, expect, newPage, saved, signUp, test } from './support'

const centre = async (el: Locator) => {
  const b = (await el.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
async function dragBy(page: Page, handle: Locator, dy: number) {
  const { x, y } = await centre(handle)
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (dy * i) / 8)
  await page.waitForTimeout(60)
  await page.mouse.up()
}
/** A finger, which Playwright can only tap with. */
async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy = 0) {
  const cdp = await page.context().newCDPSession(page)
  const at = (i: number) => [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('deleting for good needs the button to be held', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Doomed')
  await saved(page)
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await page.goto('/pages/trash')
  const open = page.getByRole('button', { name: 'Delete Doomed for good' })
  const hold = page.getByRole('dialog').getByRole('button', { name: 'Delete for good' })
  await open.click()
  await hold.click()
  await expect(page.getByText('Keep holding until it fills')).toBeVisible()
  await expect(hold).toBeVisible()
  // Leaving the button lets go of it.
  const { x, y } = await centre(hold)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(300)
  await page.mouse.move(x, y - 200)
  await page.waitForTimeout(900)
  await page.mouse.up()
  await expect(hold).toBeVisible()
  // A press without a pointer or key, as assistive technology makes, asks once more instead.
  await page.waitForTimeout(600)
  await hold.evaluate((el: HTMLElement) => el.click())
  await expect(page.getByText('Press again to confirm')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await open.click()
  await hold.focus()
  await page.keyboard.down('Enter')
  await page.waitForTimeout(1100)
  await page.keyboard.up('Enter')
  await expect(page.getByText('The trash is empty')).toBeVisible()
})

test('tiles are carried to another place and pulled wider', async ({ page, email }) => {
  expect(email).toBeTruthy()
  const titles = () => page.locator('.tile').evaluateAll((all) => all.map((t) => t.getAttribute('aria-label')))
  await page.getByRole('button', { name: 'Customise', exact: true }).click()
  const before = (await titles()) as string[]
  await page.waitForTimeout(700)
  const middle = async (l: import('@playwright/test').Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const from = await middle(page.getByRole('button', { name: /^Move Recent pages/ }))
  const to = await middle(page.getByRole('button', { name: /^Move Tasks/ }))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 8 })
  await page.mouse.move(to.x - 10, to.y, { steps: 8 })
  await page.mouse.up()
  const at = (all: (string | null)[], name: string) => all.indexOf(name)
  await expect.poll(async () => at(await titles(), 'Recent pages')).toBeLessThan(at(before, 'Recent pages'))
  await page.waitForTimeout(700)

  // The first of its row, so there is room beside it.
  const tile = page.getByRole('region', { name: 'Recent pages', exact: true })
  const was = Number(await tile.getAttribute('data-size'))
  await tile.locator('.tile-stretch').scrollIntoViewIfNeeded()
  const edge = await middle(tile.locator('.tile-stretch'))
  const step = (await page.locator('.home-board').boundingBox())!.width / 6
  await page.mouse.move(edge.x, edge.y)
  await page.mouse.down()
  await page.mouse.move(edge.x + step * 1.2, edge.y, { steps: 10 })
  await page.mouse.up()
  await expect.poll(async () => Number(await tile.getAttribute('data-size'))).toBeGreaterThan(was)
  const after = await titles()
  const wide = await tile.getAttribute('data-size')
  await page.waitForTimeout(900)
  await page.reload()
  await expect(tile).toHaveAttribute('data-size', wide!)
  expect(await titles()).toEqual(after)
})

test('a line of a page can be dragged, and a click on its handle still opens the menu', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Order')
  await block(page).click()
  await page.keyboard.type('one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('three')
  await saved(page)
  const lines = () => page.locator('textarea[data-block]').evaluateAll((all) => all.map((t) => (t as HTMLTextAreaElement).value))
  await page.locator('.block').nth(2).hover()
  await dragBy(page, page.locator('.block').nth(2).locator('.block-grip'), -90)
  await expect.poll(lines).toEqual(['three', 'one', 'two'])
  await expect(page.getByRole('menu')).toHaveCount(0)
  await saved(page)
  await page.reload()
  await expect.poll(lines).toEqual(['three', 'one', 'two'])
  await page.locator('.block').nth(1).hover()
  await page.locator('.block').nth(1).locator('.block-grip').click()
  await expect(page.getByRole('menu')).toBeVisible()
})

test('messages pile up and spread out when pointed at', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'First')
  await newPage(page, 'Second')
  await page.goto('/pages')
  for (const name of ['First', 'Second']) {
    await page.getByRole('button', { name: `Actions for ${name}` }).click()
    await page.getByRole('menuitem', { name: 'Move to trash' }).click()
    await expect(page.locator('.toast', { hasText: name })).toBeVisible()
  }
  const [older, newer] = [page.locator('.toast', { hasText: 'First' }), page.locator('.toast', { hasText: 'Second' })]
  const gap = async () => Math.abs((await centre(older)).y - (await centre(newer)).y)
  await expect.poll(gap).toBeLessThan(24)
  await newer.hover()
  await expect.poll(gap).toBeGreaterThan(44)
  // The older one can still be answered.
  await older.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('link', { name: /^First/ }).first()).toBeVisible()
})

test('controls move the way they should', async ({ page, email }) => {
  expect(email).toBeTruthy()
  // The pill is under the mode that is on, wherever that is.
  const under = async (box: string, on: string) => {
    const [a, b] = await Promise.all([page.locator(`${box} > .glide`).first().boundingBox(), page.locator(on).first().boundingBox()])
    return Math.abs(a!.x - b!.x) + Math.abs(a!.y - b!.y) + Math.abs(a!.width - b!.width)
  }
  await page.getByRole('radio', { name: 'Study' }).click()
  await expect.poll(() => under('.sidebar .mode-switch', '.sidebar .mode-switch label:has(:checked)')).toBeLessThan(2)
  await page.getByRole('link', { name: 'Automations' }).click()
  await expect.poll(() => under('.sidebar .nav', '.sidebar .nav-item[aria-current]')).toBeLessThan(2)
  await page.getByRole('navigation', { name: 'Automations' }).getByRole('link', { name: 'History' }).click()
  await expect.poll(() => under('.nav-tabs', '.nav-tabs [aria-current]')).toBeLessThan(2)

  // The search field takes more room while it is used.
  await page.goto('/pages')
  const field = page.getByRole('searchbox', { name: 'Filter pages' })
  const width = async () => (await field.boundingBox())!.width
  const small = await width()
  await field.focus()
  await expect.poll(width).toBeGreaterThan(small + 150)

  // A menu grows from the button it belongs to.
  await page.getByRole('button', { name: /^Actions for/ }).first().click()
  const origin = await page.getByRole('menu').evaluate((el) => parseFloat(getComputedStyle(el).transformOrigin) / el.offsetWidth)
  expect(origin).toBeGreaterThan(0.7)
  await page.keyboard.press('Escape')

  // A label leaves the field when there is something in it.
  await page.goto('/settings')
  const input = page.getByLabel('Current password')
  const label = page.locator('.field:has(input[autocomplete="current-password"]) > label')
  const top = async () => (await label.boundingBox())!.y - (await input.boundingBox())!.y
  const resting = await top()
  await input.fill('something')
  await expect.poll(top).toBeLessThan(resting - 4)

  // The bar gives way and takes over the title once the heading has scrolled off.
  const bar = page.getByRole('banner')
  await page.reload()
  await expect(input).toBeAttached()
  const tall = (await bar.boundingBox())!.height
  await page.getByRole('main').evaluate((el) => el.scrollTo(0, 400))
  await expect.poll(async () => (await bar.boundingBox())!.height).toBeLessThan(tall)
  await expect(bar.locator('.topbar-title')).toHaveCSS('opacity', '1')
})

test('a sheet springs up, gives when it is pulled, and is thrown away with a flick', async ({ page, email }) => {
  expect(email).toBeTruthy()
  const top = () => page.getByRole('dialog').evaluate((el) => el.getBoundingClientRect().top)
  await page.getByRole('banner').getByRole('button', { name: 'New page' }).click()
  await page.waitForTimeout(900)
  const rest = await top()
  // Pulled up it only gives a little, and comes back.
  const head = await centre(page.getByRole('dialog').locator('h2'))
  await page.mouse.move(head.x, head.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(head.x, head.y - i * 25)
  const pulled = rest - (await top())
  expect(pulled).toBeGreaterThan(8)
  expect(pulled).toBeLessThan(45)
  await page.mouse.up()
  await expect.poll(top).toBeCloseTo(rest, 0)
  // Selected words would make the next pull a drag of the words.
  expect(await page.evaluate(() => String(getSelection()))).toBe('')
  await dragBy(page, page.getByRole('dialog').locator('h2'), 240)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.is-ghost')).toHaveCount(0)
  // And it opens again as if nothing had happened.
  await page.getByRole('banner').getByRole('button', { name: 'New page' }).click()
  await expect.poll(top).toBeCloseTo(rest, 0)
  await page.getByLabel('Title', { exact: true }).fill('Still works')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('swiping finishes a task, and a scroll does not', async ({ page, email }) => {
    expect(email).toBeTruthy()
    const task = page.locator('.tile-tasks .swipe').first()
    const name = (await task.locator('.item-text').textContent())!
    await task.scrollIntoViewIfNeeded()
    const from = await centre(task.locator('.item-text'))
    await swipe(page, from, 12, -120)
    await expect(page.getByRole('checkbox', { name })).not.toBeChecked()
    await task.scrollIntoViewIfNeeded()
    // Not far enough.
    await swipe(page, await centre(task.locator('.item-text')), 50)
    await expect(page.getByRole('checkbox', { name })).not.toBeChecked()
    await swipe(page, await centre(task.locator('.item-text')), 170)
    await expect(page.getByRole('checkbox', { name })).toBeChecked()
  })

  test('a sheet can be pulled down', async ({ page, email }) => {
    expect(email).toBeTruthy()
    await page.getByRole('button', { name: 'New page' }).first().click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    const head = await centre(sheet.locator('h2'))
    await swipe(page, head, 0, 14)
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(600)
    await swipe(page, head, 0, 260)
    await expect(sheet).toHaveCount(0)
    // Nothing of it stays behind.
    await expect(page.locator('.is-ghost')).toHaveCount(0)
  })
})

for (const [driver, moves] of [['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', true], ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', false], ['llvmpipe (LLVM 17.0.6, 256 bits)', false]] as const) {
  test(`the background ${moves ? 'moves with' : 'holds still without'} a graphics card: ${driver}`, async ({ page }) => {
    // Browsers may call any of them fast, so only the name is changed, and every picture is counted.
    await page.addInitScript((driver) => {
      const Gl = WebGL2RenderingContext.prototype
      const { getParameter, drawArrays } = Gl
      Gl.getParameter = function (name) { return name === 0x9246 ? driver : getParameter.call(this, name) }
      Gl.drawArrays = function (...a) { Object.assign(window, { pictures: ((window as { pictures?: number }).pictures ?? 0) + 1 }); drawArrays.apply(this, a) }
      const { getContext } = HTMLCanvasElement.prototype
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) { return getContext.call(this, kind, { ...options, failIfMajorPerformanceCaveat: false }) } as typeof getContext
    }, driver)
    await signUp(page)
    await expect(page.locator('.backdrop canvas')).toBeAttached()
    const pictures = () => page.evaluate(() => (window as { pictures?: number }).pictures ?? 0)
    await expect.poll(pictures).toBeGreaterThan(0)
    // The home screen arrives with some movement of its own.
    await expect.poll(async () => { const was = await pictures(); await page.waitForTimeout(400); return (moves || (await pictures()) === was) }, { timeout: 15_000 }).toBe(true)
    const before = await pictures()
    for (let i = 0; i < 12; i++) await page.mouse.move(200 + i * 30, 300)
    if (moves) await expect.poll(pictures).toBeGreaterThan(before + 3)
    else {
      await page.waitForTimeout(500) // Long enough for a dozen pictures.
      expect(await pictures()).toBeLessThanOrEqual(before + 1)
    }
  })
}

test('everything still works with reduced motion', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await page.getByRole('radio', { name: 'Work' }).click()
  await expect(page.getByRole('radio', { name: 'Work' })).toBeChecked()
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 20).length)).toBe(0)
})

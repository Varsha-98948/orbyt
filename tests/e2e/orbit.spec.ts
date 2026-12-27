import { block, expect, newPage, saved, signUp, test } from './support'
import type { Page } from '@playwright/test'

// The app as everyone first meets it: an orbit at the bottom, and a dashboard.
test.use({ bar: 'dock' })

const root = (page: Page) => page.locator('html')
const mode = (page: Page) => page.locator('.planet:not(.orbit-core)')
const tile = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('the planet opens the modes, and rolling it goes to the next one', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await expect(mode(page)).toContainText('Personal')
  await mode(page).click()
  const modes = page.getByRole('dialog', { name: 'Modes' })
  await expect(modes.getByRole('button', { name: 'Personal', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(modes).toHaveCount(0)
  await expect(mode(page)).toBeFocused()
  await mode(page).click()
  await modes.getByRole('button', { name: 'Study', exact: true }).click()
  await expect(mode(page)).toContainText('Study')
  await page.waitForTimeout(600)

  const roll = async (by: number) => {
    const b = (await mode(page).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + by, b.y + b.height / 2, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(600)
  }
  await roll(-60)
  await expect(mode(page)).not.toContainText('Study')
  // A roll is not a press.
  await expect(modes).toHaveCount(0)
  await roll(60)
  await expect(mode(page)).toContainText('Study')
  // A small slip of the hand leaves things as they are.
  await roll(14)
  await expect(mode(page)).toContainText('Study')
})

test('a swipe or a press counts while the mode is still changing', async ({ page, email }) => {
  expect(email).toBeTruthy()
  const modes = page.getByRole('dialog', { name: 'Modes' })
  const change = async (to: string) => {
    await mode(page).click()
    await modes.getByRole('button', { name: to, exact: true }).click()
    await expect(root(page)).toHaveAttribute('data-reveal', '')
  }
  const b = (await mode(page).boundingBox())!
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]

  await change('Study')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 60, y, { steps: 6 })
  await page.mouse.up()
  await expect(mode(page)).toContainText('Projects')
  await expect(modes).toHaveCount(0)

  await change('Study')
  await page.mouse.click(x, y)
  await expect(modes).toBeVisible()
})

test('a mode is shared, edited or deleted from its own menu', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await mode(page).click()
  await page.getByRole('button', { name: 'Study', exact: true }).click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'Study mode' })
  await expect(menu).toBeInViewport({ ratio: 1 })
  await expect(menu.getByRole('menuitem', { name: /Delete/ })).toBeVisible()
  await menu.getByRole('menuitem', { name: /Share/ }).click()
  await expect(page.getByRole('dialog', { name: 'Share Study' })).toBeVisible()
})

test('a thought becomes a task, a deadline or a page', async ({ page, email }) => {
  expect(email).toBeTruthy()
  const box = page.getByLabel('What’s on your mind?')
  await box.fill('Buy sun cream')
  await box.press('Enter')
  await expect(tile(page, 'Tasks')).toContainText('Buy sun cream')
  await box.fill('Essay on tides tomorrow')
  await box.press('Enter')
  await expect(tile(page, 'Deadlines')).toContainText('Essay on tides')
  await expect(page.getByText('Essay on tides is due tomorrow').first()).toBeVisible()
  await page.getByLabel('Save as').getByText('Page').click()
  await box.fill('Trip to the sea')
  await box.press('Enter')
  await expect(tile(page, 'Recent pages')).toContainText('Trip to the sea')
  await page.reload()
  await expect(tile(page, 'Tasks')).toContainText('Buy sun cream')
  await expect(tile(page, 'Deadlines')).toContainText('Essay on tides')
})

test('more tiles come from the shelf and keep what is put in them', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await page.getByRole('button', { name: 'Customise', exact: true }).click()
  await page.locator('.shelf').getByRole('button', { name: /^Sticky note/ }).click()
  await page.getByRole('button', { name: 'Change Sticky note' }).click()
  await page.getByRole('button', { name: 'Teal', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(tile(page, 'Sticky note')).toHaveAttribute('data-tone', 'teal')
  await tile(page, 'Sticky note').getByRole('textbox').fill('Locker 214')
  await tile(page, 'Sticky note').getByRole('textbox').blur()
  await page.waitForTimeout(1200)
  await page.reload()
  await expect(tile(page, 'Sticky note').getByRole('textbox')).toHaveValue('Locker 214')
  await expect(tile(page, 'Sticky note')).toHaveAttribute('data-tone', 'teal')
})

test.describe(() => {
  // A time zone that belongs to no country, as on many servers.
  test.use({ timezoneId: 'UTC' })
  test('the calendar asks for a country when the time zone doesn’t tell', async ({ page, email }) => {
    expect(email).toBeTruthy()
    const calendar = tile(page, 'Calendar')
    await calendar.getByRole('button', { name: 'Next month' }).click()
    await expect(calendar.getByLabel('Holidays in').locator('option:checked')).toHaveText('choose a country')
    await expect(calendar.getByRole('button', { name: /Lantern Day/ })).toHaveCount(0)
    await calendar.getByLabel('Holidays in').selectOption({ label: 'Japan' })
    await expect(calendar.getByRole('button', { name: /Lantern Day/ }).first()).toBeVisible()
  })
})

test.describe(() => {
  // The country follows from the time zone, so the test has to say where it is.
  test.use({ timezoneId: 'Asia/Kolkata' })
  test('the calendar shows holidays without any setup, and takes deadlines', async ({ page, email }) => {
    expect(email).toBeTruthy()
    const calendar = tile(page, 'Calendar')
    await calendar.getByRole('button', { name: 'Next month' }).click()
    await calendar.getByRole('button', { name: /Lantern Day/ }).first().click()
    await expect(calendar.getByRole('listitem').filter({ hasText: 'Public holiday' })).toContainText('Lantern Day')

    await calendar.getByRole('button', { name: 'Add a deadline' }).click()
    await page.getByLabel('What is due?').fill('Lantern essay')
    await page.getByRole('button', { name: 'Add deadline' }).click()
    await expect(calendar.getByRole('button', { name: /Lantern Day, Lantern essay is due/ })).toHaveAttribute('aria-pressed', 'true')

    // The keyboard walks through the days, and from one month into another.
    await calendar.getByRole('button', { name: /Lantern essay is due/ }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(calendar.locator('.cal-day:focus')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('PageUp')
    await expect(calendar.locator('.cal-day:focus')).toHaveAttribute('aria-pressed', 'true')
    await calendar.getByRole('button', { name: 'Today' }).click()
    await expect(calendar.locator('[aria-current=date]')).toHaveAttribute('aria-pressed', 'true')

    await calendar.getByLabel('Holidays in').selectOption({ label: 'Japan' })
    await expect(calendar.getByLabel('Holidays in')).toHaveValue('JP')
    await page.waitForTimeout(1200)
    await page.reload()
    await expect(calendar.getByLabel('Holidays in')).toHaveValue('JP')
  })
})

test('colours, fonts and shapes are changed, kept, and given to a friend as a code', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Colours', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const paper = () => root(page).evaluate((el) => getComputedStyle(el).getPropertyValue('--bg'))
  const before = await paper()
  await dialog.locator('.palettes button').nth(1).click()
  await expect.poll(paper).not.toBe(before)
  const chosen = await paper()
  await dialog.getByRole('tab', { name: 'Saved' }).click()
  await dialog.getByLabel('Name for this look').fill('Mine')
  await dialog.getByRole('button', { name: 'Save look' }).click()
  await dialog.getByRole('button', { name: 'Copy the code of Mine' }).click()
  const code = await page.evaluate(() => navigator.clipboard.readText())
  expect(code).toMatch(/^orbyt1:/)
  await page.keyboard.press('Escape')
  await page.reload()
  await expect.poll(paper).toBe(chosen)

  const friend = await context.browser()!.newContext()
  const other = await friend.newPage()
  await signUp(other)
  await other.goto('/settings')
  await other.getByRole('button', { name: 'Saved looks', exact: true }).click()
  await other.getByLabel('Theme code').fill('orbyt1:nonsense')
  await other.getByRole('button', { name: 'Wear it' }).click()
  await expect(other.getByText('That isn’t a theme code', { exact: false }).first()).toBeVisible()
  await other.getByLabel('Theme code').fill(code)
  await other.getByRole('button', { name: 'Wear it' }).click()
  await expect.poll(() => root(other).evaluate((el) => getComputedStyle(el).getPropertyValue('--bg'))).toBe(chosen)
  await friend.close()
})

test('a toggle list is one press away, and folds all at once', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Revision')
  const add = page.getByRole('group', { name: 'Add to the end of the page' })
  await add.getByRole('button', { name: 'Toggle list' }).click()
  await page.keyboard.type('What is osmosis?')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Water moving across a membrane')
  await add.getByRole('button', { name: 'Toggle list' }).click()
  await page.keyboard.type('What is diffusion?')
  await expect(page.locator('.block-toggle')).toHaveCount(2)
  await add.getByRole('button', { name: 'Fold all' }).click()
  await expect(page.locator('textarea[data-block]')).toHaveCount(2)
  await add.getByRole('button', { name: 'Open all' }).click()
  await expect(block(page, 1)).toHaveValue('Water moving across a membrane')
  // From the plus beside a toggle comes the next one of the list, not one inside it.
  await page.locator('.block').first().hover()
  await page.getByRole('button', { name: 'Add a line below' }).first().click()
  await page.getByRole('menu', { name: 'Add below' }).getByRole('menuitem', { name: 'Toggle list' }).click()
  await page.keyboard.type('Between')
  await expect.poll(() => page.locator('textarea[data-block]').evaluateAll((all) => all.map((t) => (t as HTMLTextAreaElement).value))).toEqual(['What is osmosis?', 'Water moving across a membrane', 'Between', 'What is diffusion?'])
  await saved(page)
})

test('pinning a page shows', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Keep this')
  const pin = page.getByRole('button', { name: /^(Pin|Unpin)/ })
  const fill = () => pin.locator('svg').evaluate((el) => getComputedStyle(el).fill)
  expect(await fill()).toBe('none')
  await pin.click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(fill).not.toBe('none')
})

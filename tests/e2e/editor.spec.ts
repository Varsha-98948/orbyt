import { block, expect, newPage, openFromSidebar, saved, test } from './support'

const SAVE = '**/api/workspace/pages/*/blocks'

test('typing and leaving at once keeps the text', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Quick exit')
  await block(page).pressSequentially('Typed just before leaving')
  await openFromSidebar(page, 'Home')
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  await openFromSidebar(page, 'Quick exit')
  await expect(block(page)).toHaveValue('Typed just before leaving')
  await page.reload()
  await expect(block(page)).toHaveValue('Typed just before leaving')
})

test('typing and reloading at once keeps the text', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Quick reload')
  page.on('dialog', (d) => void d.accept())
  await block(page).pressSequentially('Typed just before a reload')
  await page.reload()
  await expect(block(page)).toHaveValue('Typed just before a reload')
  await saved(page)
})

test('text typed while a save is on its way and the device is slow to store survives a reload', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Slow device')
  page.on('dialog', (d) => void d.accept())
  // Everything that wants to write waits behind this, as on a computer that can hardly keep up.
  await page.evaluate(() => new Promise<void>((ready) => {
    const open = indexedDB.open('orbyt-outbox')
    open.onsuccess = () => {
      const store = open.result.transaction('operations', 'readwrite').objectStore('operations')
      const hold = () => { store.count().onsuccess = hold }
      hold()
      ready()
    }
  }))
  let first = true
  let began = () => {}
  const sending = new Promise<void>((resolve) => (began = resolve))
  await page.route(SAVE, async (r) => {
    if (r.request().method() !== 'PUT' || !first) return r.continue()
    first = false
    began()
    await new Promise((f) => setTimeout(f, 1500))
    await r.continue().catch(() => {}) // The page it came from is gone.
  })
  await block(page).pressSequentially('First words')
  await sending
  await block(page).pressSequentially(', and the rest')
  await page.reload()
  await expect(block(page)).toHaveValue('First words, and the rest')
  await saved(page)
})

test('fast typing on a slow network ends with every character stored, one save at a time', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Slow')
  let active = 0
  let most = 0
  await page.route(SAVE, async (r) => {
    if (r.request().method() !== 'PUT') return r.continue()
    most = Math.max(most, ++active)
    await new Promise((f) => setTimeout(f, 600))
    await r.continue()
    active--
  })
  const text = 'The quick brown fox jumps over the lazy dog and keeps running until the end of the line.'
  await block(page).pressSequentially(text, { delay: 25 })
  await saved(page)
  expect(most).toBe(1)
  await page.reload()
  await expect(block(page)).toHaveValue(text)
})

test('a failed save keeps the text, says so, and works again', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Failing')
  await block(page).fill('First version')
  await saved(page)
  await page.route(SAVE, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: { ok: false, code: 'internal', error: 'Something went wrong on our side. Please try again.' } }) : r.continue()))
  await block(page).fill('Second version')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'error')
  await expect(page.getByText('Your text is kept on this device.', { exact: false })).toBeVisible()
  await expect(block(page)).toHaveValue('Second version')
  await page.unroute(SAVE)
  await page.getByRole('button', { name: 'Try again' }).click()
  await saved(page)
  await page.reload()
  await expect(block(page)).toHaveValue('Second version')
})

test('text written offline is saved when the connection returns', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Offline')
  await saved(page)
  await context.setOffline(true)
  await block(page).fill('Written on a train')
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'offline')
  await context.setOffline(false)
  await saved(page)
  await page.reload()
  await expect(block(page)).toHaveValue('Written on a train')
})

test('the same line changed in two tabs asks which to keep and loses neither', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Shared')
  await block(page).fill('Original')
  await saved(page)
  const second = await context.newPage()
  await second.goto(page.url())
  await expect(block(second)).toHaveValue('Original')
  await block(page).fill('From the first tab')
  await saved(page)
  await block(second).fill('From the second tab')
  await expect(second.getByText('This page was also changed somewhere else.')).toBeVisible()
  await second.getByRole('button', { name: 'Compare' }).click()
  await expect(second.getByRole('dialog')).toContainText('From the first tab')
  await second.getByRole('button', { name: 'Keep this version' }).click()
  await saved(second)
  await second.reload()
  await expect(block(second)).toHaveValue('From the second tab')
  await second.getByRole('button', { name: 'Page actions' }).click()
  await second.getByRole('menuitem', { name: 'History' }).click()
  await expect(second.getByRole('dialog')).toContainText('From the first tab')
})

test('different lines changed in two tabs are merged', async ({ page, email, context }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Merged')
  await block(page).fill('One')
  await block(page).press('Enter')
  await block(page, 1).fill('Two')
  await saved(page)
  const second = await context.newPage()
  await second.goto(page.url())
  await expect(block(second, 1)).toHaveValue('Two')
  await block(page).fill('One, changed')
  await saved(page)
  await block(second, 1).fill('Two, changed')
  await saved(second)
  await expect(block(second)).toHaveValue('One, changed')
  await expect(block(second, 1)).toHaveValue('Two, changed')
})

test('a page that cannot load is not editable', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Unreachable')
  await block(page).fill('Important')
  await saved(page)
  await page.route(SAVE, (r) => r.fulfill({ status: 500, json: { ok: false, error: 'Something went wrong on our side. Please try again.' } }))
  await page.reload()
  await expect(page.getByText('so nothing can be overwritten', { exact: false })).toBeVisible()
  await expect(block(page)).toHaveCount(0)
  await page.unroute(SAVE)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(block(page)).toHaveValue('Important')
})

test('blocks: markers, menu, Enter, Backspace, moving and undo', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Blocks')
  await block(page).click()
  await page.keyboard.type('# Plan')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[] Buy tea')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Buy cake')
  await expect(page.locator('.block-heading-1')).toHaveCount(1)
  await expect(page.locator('.block-checklist')).toHaveCount(2)
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect(block(page, 1)).toHaveValue('Buy cake')
  await expect(block(page, 1)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect(block(page, 1)).toHaveValue('Buy tea')
  await page.keyboard.press('Control+Shift+z')
  await expect(block(page, 1)).toHaveValue('Buy cake')
  await block(page, 2).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/num')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('.block-numbered_list')).toHaveCount(1)
  await page.keyboard.type('first')
  await saved(page)
  // Tasks written here are on the home screen.
  await openFromSidebar(page, 'Home')
  await expect(page.getByRole('checkbox', { name: 'Buy tea' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Buy tea' }).check()
  await openFromSidebar(page, 'Blocks')
  await expect(page.getByRole('checkbox', { name: 'Done: Buy tea' })).toBeChecked()
})

test('linking to a page, and renaming it, keeps the link working', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Target')
  await newPage(page, 'Source')
  await block(page).click()
  await page.keyboard.type('See [[Tar')
  await expect(page.getByRole('option', { name: /Target/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(block(page)).toHaveValue('See [[Target]]')
  await saved(page)
  await page.locator('.grow-text a').click()
  await expect(page.getByLabel('Page title')).toHaveValue('Target')
  await page.getByLabel('Page title').fill('Renamed')
  await page.getByLabel('Page title').press('Enter')
  await expect(page.getByRole('navigation', { name: 'Location' })).toContainText('Renamed')
  await page.getByRole('button', { name: 'Page details' }).click()
  await page.getByRole('complementary', { name: 'About this page' }).getByRole('link', { name: 'Source' }).click()
  await expect(block(page)).toHaveValue('See [[Renamed]]')
})

test('what links here is right when opened while a rename is still being saved', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Source')
  await block(page).fill('See [[Target]]')
  await saved(page)
  await newPage(page, 'Target')
  // The panel asks at the moment the title is changing, and is told that nothing links here.
  let asked = () => {}
  const panelAsked = new Promise<void>((done) => { asked = done })
  await page.route('**/api/workspace/pages/*', async (r) => {
    if (r.request().method() === 'PATCH') await panelAsked
    await r.continue()
  })
  await page.route('**/backlinks', async (r) => {
    await r.fulfill({ json: { ok: true, backlinks: [] } })
    asked()
  }, { times: 1 })
  await page.getByLabel('Page title').fill('Renamed')
  await page.getByLabel('Page title').press('Enter')
  await page.getByRole('button', { name: 'Page details' }).click()
  await expect(page.getByRole('complementary', { name: 'About this page' }).getByRole('link', { name: 'Source' })).toBeVisible()
})

test('trash and undo', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Mistake')
  await block(page).fill('Still here')
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await expect(page).toHaveURL('/pages')
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('main').getByRole('link', { name: /Mistake/ }).click()
  await expect(block(page)).toHaveValue('Still here')
})

test('a page can be renamed with Enter while its text is still loading', async ({ page, email }) => {
  expect(email).toBeTruthy()
  await newPage(page, 'Slow to load')
  await saved(page)
  const held = Promise.withResolvers<void>()
  await page.route(SAVE, async (r) => { await held.promise; await r.continue() })
  await page.reload()
  await page.getByLabel('Page title').fill('Renamed early')
  await page.getByLabel('Page title').press('Enter')
  await expect(page.getByRole('navigation', { name: 'Location' })).toContainText('Renamed early')
  held.resolve()
  await expect(block(page)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Page title')).toHaveValue('Renamed early')
})

import { test, expect, snapshot, createOrder, type Page } from './fixture'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const cap = (p: Page) => p.getByLabel(/Status for Bearing cap/)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(cap(page)).toBeEnabled()
})

test('delayed patch and search', async ({ page }) => {
  let release!: () => void
  const wait = new Promise<void>((r) => (release = r))
  await page.route('**/api/orders/*', async (r) => {
    const response = await r.fetch()
    await wait
    await r.fulfill({ response })
  })
  await cap(page).focus()
  await cap(page).selectOption('In progress')
  const search = page.getByLabel('Search orders')
  await search.fill('Bear')
  await expect(search).toBeFocused()
  release()
  await expect(btn(page, 'Undo')).toBeVisible()
  expect(await search.evaluate((el) => (el as HTMLInputElement).selectionStart)).toBe(4)
  await expect(search).toBeFocused({ timeout: 700 })
})

test('failed second change keeps previous confirmed undo', async ({ page }) => {
  await cap(page).selectOption('In progress')
  await expect(btn(page, 'Undo')).toBeVisible()
  await page.route('**/api/orders/*', (r) => r.abort(), { times: 1 })
  await cap(page).selectOption('Pending')
  await expect(btn(page, 'Retry')).toBeVisible()
  await page.reload()
  await expect(cap(page)).toHaveValue('In progress')
  await expect(btn(page, 'Undo')).toBeVisible({ timeout: 2000 })
})

test('cannot accept same revision with additional fabricated row', async ({ page }) => {
  const data = await snapshot(page)
  data.orders.push({ ...data.orders[0]!, id: 9876543, product: 'Unexpected part' })
  await page.route('**/api/orders', (r) =>
    r.fulfill({ json: data, headers: { 'X-API-Version': '1.0.0' } }),
  )
  const response = page.waitForResponse('**/api/orders')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await response
  await expect(cap(page)).toBeDisabled({ timeout: 1600 })
  await expect(page.locator('[data-order="9876543"]')).toHaveCount(0)
})

test('uncertain Undo retry keeps the original mutation identifier', async ({ page }) => {
  await cap(page).selectOption('In progress')
  const keys: string[] = []
  await page.route('**/api/orders/*', (r) => {
    keys.push(r.request().postDataJSON().mutationId)
    return keys.length === 1 ? r.abort() : r.continue()
  })
  await btn(page, 'Undo').click()
  await btn(page, 'Retry').click()
  await expect(cap(page)).toHaveValue('Pending')
  expect(keys).toHaveLength(2)
  expect(keys[0] === keys[1]).toBe(true)
})

test('session lost with memory-only draft', async ({ page, context }) => {
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (this === sessionStorage) throw Error('quota')
      return write.call(this, k, v)
    }
  })
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Local draft')
  await expect(page.getByText(/only in memory/)).toBeVisible()
  await context.clearCookies()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.getByRole('button', { name: /Production backlog/ }).click()
  await btn(page, 'Sign in').click()
  await expect(cap(page)).toBeVisible()
  await btn(page, 'Resume draft').click()
  await expect(page.getByLabel('Product name')).toHaveValue('Local draft')
})

for (const status of [401, 403]) {
  test(
    'authentication loss hides queue even without a problem body ' + status,
    async ({ page, context }) => {
      await context.clearCookies()
      await page.route('**/api/orders', (r) =>
        r.fulfill({
          status,
          contentType: 'text/html',
          body: status === 401 ? '' : '<p>Sign in</p>',
        }),
      )
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await expect(btn(page, 'Sign in')).toBeEnabled({ timeout: 2500 })
      await expect(page.locator('.order')).toHaveCount(0)
    },
  )
}

test('reset timeout after commit and review', async ({ page }) => {
  const before = await snapshot(page)
  await page.locator('.account').click()
  await btn(page, 'Reset demo data').click()
  let reads = 0,
    writes = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/orders')) reads++
    if (r.url().endsWith('/api/demo/reset')) writes++
  })
  await page.route('**/api/demo/reset', async (r) => {
    const response = await r.fetch()
    expect(response.status()).toBe(200)
    await createOrder(page, {
      product: 'After reset',
      quantity: 6,
      due: before.workspace.businessDate,
    })
    // The browser must time out. Do not send a second destructive request.
  })
  await btn(page, 'Reset orders').click()
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 8500 })
  const after = await snapshot(page)
  expect(after.workspace.generation).toBe(before.workspace.generation + 1)
  expect(reads).toBeGreaterThan(0)
  await expect(page.locator('[data-order="' + before.orders[0]!.id + '"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /After reset MO-/ })).toBeVisible()
  await expect(page.locator('[data-order="' + after.orders[0]!.id + '"]')).toBeVisible()
  expect(writes).toBe(1)
})

test('logout A after switch from B clears both accounts', async ({ page }) => {
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Draft from B')
  await btn(page, 'Save for later').click()
  await page.locator('.account').click()
  await page.getByRole('button', { name: /^Routine production/ }).click()
  await expect(page.locator('.account')).toContainText('Routine production')
  await page.locator('.account').click()
  await btn(page, 'Sign out').click()
  await page.getByRole('button', { name: /Production backlog/ }).click()
  await btn(page, 'Sign in').click()
  await expect(cap(page)).toBeVisible()
  await expect(btn(page, 'Resume draft')).toHaveCount(0)
})

for (const status of [200, 204])
  test('missing snapshot disables writes ' + status, async ({ page }) => {
    await page.route('**/api/orders', (r) =>
      r.fulfill({
        status,
        body: status === 200 ? 'null' : '',
        contentType: 'application/json',
        headers: { 'X-API-Version': '1.0.0' },
      }),
    )
    const response = page.waitForResponse('**/api/orders')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    expect((await response).status()).toBe(status)
    await expect(cap(page)).toBeDisabled({ timeout: 1500 })
  })

test('compact storage fallback retains unconfirmed request after reload', async ({ page }) => {
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (this === sessionStorage && !k.includes('.pending.')) throw Error('quota')
      return write.call(this, k, v)
    }
  })
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Fallback')
  await page.getByLabel('Quantity', { exact: true }).fill('34')
  await page.getByLabel('Due date', { exact: true }).fill('2026-12-29')
  await page.route('**/api/orders?lookup=creation', (r) => r.abort(), { times: 1 })
  await page.route('**/api/orders', async (r) => {
    if (r.request().method() !== 'POST') return r.continue()
    await r.fetch()
    await r.abort()
  })
  await btn(page, 'Create order').click()
  await expect(page.getByText('Save unconfirmed', { exact: true })).toBeVisible()
  await page.reload()
  await page.locator('.account').click()
  await page.getByRole('button', { name: /^Routine production/ }).click()
  await expect(page.locator('.account')).toContainText('Routine production')
  await expect(btn(page, 'Resume draft')).toHaveCount(0)
  await expect(page.getByText('Fallback')).toHaveCount(0)
  await page.locator('.account').click()
  await page.getByRole('button', { name: /^Production backlog/ }).click()
  await btn(page, 'Resume draft').click()
  await expect(page.getByText(/Saved as MO-/)).toBeVisible()
  expect((await snapshot(page)).orders.filter((o) => o.product === 'Fallback')).toHaveLength(1)
})

test('offline draft resumes with historical deadline after reconnect', async ({
  page,
  context,
}) => {
  await context.setOffline(true)
  await expect(cap(page)).toBeDisabled()
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Offline sample')
  await page.getByLabel('Quantity', { exact: true }).fill('45')
  await page.getByLabel('Due date', { exact: true }).fill('2024-01-01')
  await context.setOffline(false)
  await btn(page, 'Create order').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot(page)).orders[0]).toMatchObject({
    product: 'Offline sample',
    quantity: 45,
    due: '2024-01-01',
  })
})

test('a memory-only draft is quarantined across account switches and retired on reset', async ({
  page,
}) => {
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith('sudu.drafts.')) throw Error('No draft storage')
      set.call(this, key, value)
    }
  })
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Quarantined')
  await page.getByLabel('Quantity', { exact: true }).fill('15')
  await page.getByLabel('Due date', { exact: true }).fill('2026-12-10')
  await btn(page, 'Create order').click()
  await expect(page.getByText(/Order not sent/)).toBeVisible()
  await page.keyboard.press('Escape')
  const switchTo = async (name: string) => {
    await page.locator('.account').click()
    await page.getByRole('button', { name: new RegExp('^' + name) }).click()
    await expect(page.locator('.account')).toContainText(name)
  }
  await switchTo('Routine production')
  await expect(btn(page, 'Resume draft')).toHaveCount(0)
  await switchTo('Production backlog')
  await btn(page, 'Resume draft').click()
  await expect(page.getByLabel('Product name')).toHaveValue('Quarantined')
  await page.keyboard.press('Escape')
  await page.locator('.account').click()
  await btn(page, 'Reset demo data').click()
  await btn(page, 'Reset orders').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(btn(page, 'Resume draft')).toHaveCount(0)
  expect((await snapshot(page)).orders.some((o) => o.product === 'Quarantined')).toBe(false)
})

test('sign-out clears an active sibling tab and removes its own protected work', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/')
  await btn(other, 'New order').click()
  await other.getByLabel('Product name').fill('Sibling work')
  await btn(other, 'Save for later').click()
  await expect(btn(other, 'Resume draft')).toBeVisible()
  await page.locator('.account').click()
  await btn(page, 'Sign out').click()
  await expect(btn(other, 'Sign in')).toBeEnabled()
  expect(
    await other.evaluate(() =>
      Object.keys(sessionStorage).some((k) => /^sudu\.(drafts|undo)\./.test(k)),
    ),
  ).toBe(false)
})

test('a scheduled poll cannot displace the snapshot needed to confirm a creation', async ({
  page,
}) => {
  await btn(page, 'New order').click()
  await page.getByLabel('Product name').fill('Shift bolt')
  await page.getByLabel('Quantity', { exact: true }).fill('30')
  await page.getByLabel('Due date', { exact: true }).fill('2026-01-01')
  await createOrder(page, { product: 'Other shift', quantity: 1, due: '2026-01-01' })
  let post = false,
    held = false
  await page.route('**/api/orders', async (route) => {
    if (route.request().method() === 'POST') post = true
    else if (post && !held) {
      held = true
      const response = await route.fetch()
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await route.fulfill({ response })
      return
    }
    await route.continue()
  })
  await btn(page, 'Create order').click()
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 2500 })
  expect(held).toBe(true)
  await expect(page.locator('.feedback')).toContainText('Shift bolt')
  await expect(page.locator('.order').filter({ hasText: 'Other shift' })).toHaveCount(1)
})

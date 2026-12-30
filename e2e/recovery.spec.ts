import { test, expect, snapshot, createOrder, completeOrder, type Page } from './fixture'

const draft = { product: 'Rotor coupling', quantity: 12, due: '2027-01-01' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const quantity = (page: Page) => page.getByLabel('Quantity', { exact: true })
const matches = async (page: Page) =>
  (await snapshot(page)).orders.filter((o) => o.product === draft.product)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Valve housing')).toBeVisible()
})

async function fill(page: Page) {
  await button(page, 'New order').click()
  await page.getByLabel('Product name').fill(draft.product)
  await quantity(page).fill(String(draft.quantity))
  await page.getByLabel('Due date', { exact: true }).fill(draft.due)
}

async function openReset(page: Page) {
  await page.locator('button.account').click()
  await button(page, 'Reset demo data').click()
  await expect(button(page, 'Cancel')).toBeFocused()
}

// The real server commits. Only the response back to this tab is lost.
async function dropReply(page: Page, path: string) {
  const codes: number[] = []
  await page.route('**/api/' + path, async (route) => {
    if (route.request().method() === 'GET') return route.continue()
    const response = await route.fetch()
    codes.push(response.status())
    await route.abort()
  })
  return codes
}

test('lost creation confirmation is recovered by key without another write', async ({ page }) => {
  await fill(page)
  const codes = await dropReply(page, 'orders')
  const lookup = page.waitForResponse('**/api/orders?lookup=creation')
  await button(page, 'Create order').click()
  await expect(button(page, 'View order')).toBeVisible()
  expect((await lookup).status()).toBe(200)
  expect(codes).toEqual([201])
  expect(await matches(page)).toMatchObject([draft])
})

test('original wins while correction is open and both attempts share one identifier', async ({
  page,
}) => {
  await fill(page)
  await page.route('**/api/orders?lookup=creation', (route) => route.abort(), { times: 1 })
  const keys: string[] = []
  const codes: number[] = []
  await page.route('**/api/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    keys.push(route.request().headers()['idempotency-key']!)
    const response = await route.fetch()
    codes.push(response.status())
    if (codes.length === 1) await route.abort()
    else await route.fulfill({ response })
  })
  await button(page, 'Create order').click()
  await button(page, 'Draft correction').click()
  await quantity(page).fill('18')
  await button(page, 'Submit correction').click()
  await expect(page.getByRole('dialog')).toContainText('Only one order was saved')
  await expect(page.getByRole('dialog')).toContainText('Correction · Rotor coupling · 18 units')
  expect(codes).toEqual([201, 409])
  expect(Boolean(keys[0]) && keys[0] === keys[1]).toBe(true)
  expect(await matches(page)).toMatchObject([draft])
})

test('browser storage unavailable prevents sending an unrecoverable order', async ({ page }) => {
  await fill(page)
  let writes = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/orders')) writes++
  })
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage) throw new DOMException('Storage full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  })
  await button(page, 'Create order').click()
  await expect(page.getByRole('dialog')).toContainText('Order not sent')
  await expect(quantity(page)).toHaveValue(String(draft.quantity))
  expect(writes).toBe(0)
  expect(await matches(page)).toHaveLength(0)
})

test('status conflict waits for reapplication on the reviewed version', async ({ page }) => {
  const order = (await snapshot(page)).orders.find((o) => o.product === 'Drive shaft')!
  await completeOrder(page, order)
  await page.getByLabel(/Status for Drive shaft/).selectOption('Pending')
  const apply = button(page, 'Apply Pending')
  await expect(apply).toBeVisible()
  const current = async () => (await snapshot(page)).orders.find((o) => o.id === order.id)
  expect(await current()).toMatchObject({ status: 'Completed', version: order.version + 1 })
  await apply.click()
  await expect(page.getByLabel(/Status for Drive shaft/)).toHaveValue('Pending')
  expect(await current()).toMatchObject({ status: 'Pending', version: order.version + 2 })
})

test('lost PATCH and Undo replies recover exactly two transitions', async ({ page }) => {
  const order = (await snapshot(page)).orders.find((o) => o.product === 'Drive shaft')!
  const status = page.getByLabel(/Status for Drive shaft/)
  const codes = await dropReply(page, 'orders/' + order.id)
  await status.selectOption('Pending')
  await expect(button(page, 'Undo')).toBeVisible()
  await expect(status).toHaveValue('Pending')
  await button(page, 'Undo').click()
  await expect(status).toHaveValue(order.status)
  expect(codes).toEqual([200, 200])
  expect((await snapshot(page)).orders.find((o) => o.id === order.id)).toMatchObject({
    status: order.status,
    version: order.version + 2,
  })
})

test('stale reset requires a new confirmation after reviewing the intervening order', async ({
  page,
}) => {
  const { workspace } = await snapshot(page)
  await openReset(page)
  const added = await createOrder(page, draft)
  await button(page, 'Reset orders').click()
  await expect(button(page, 'Review orders')).toBeFocused()
  await expect(page.getByRole('alert')).toContainText('MO-' + added.id + ' · ' + draft.product)
  expect(await matches(page)).toEqual([added])
  await button(page, 'Review orders').click()
  await expect(button(page, draft.product + ' MO-' + added.id)).toBeFocused()
  await openReset(page)
  await button(page, 'Reset orders').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await snapshot(page)).workspace.generation).toBe(workspace.generation + 1)
  expect(await matches(page)).toHaveLength(0)
})

test('lost reset reply is resolved by generation without a second reset', async ({ page }) => {
  const { workspace, orders } = await snapshot(page)
  const codes = await dropReply(page, 'demo/reset')
  await openReset(page)
  await button(page, 'Reset orders').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const current = await snapshot(page)
  expect(current.workspace.generation).toBe(workspace.generation + 1)
  expect(codes).toEqual([200])
  expect(current.orders.every((o) => o.id > orders[0]!.id)).toBe(true)
  await expect(
    button(page, current.orders[0]!.product + ' MO-' + current.orders[0]!.id),
  ).toBeVisible()
})

test('a committed correction prevents a delayed original from creating a second order', async ({
  page,
}) => {
  await fill(page)
  const original: Record<string, string> = {}
  await page.route('**/api/orders', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST' || original.origin) return route.continue()
    const headers = request.headers()
    for (const name of [
      'origin',
      'x-workspace-id',
      'x-generation',
      'x-csrf-token',
      'idempotency-key',
    ])
      original[name] = headers[name]!
    await route.abort()
  })
  await button(page, 'Create order').click()
  await button(page, 'Draft correction').click()
  await quantity(page).fill('18')
  await button(page, 'Submit correction').click()
  await expect(page.getByRole('dialog')).toContainText('Only one order was saved')
  const late = await page.request.post('/api/orders', { headers: original, data: draft })
  expect(late.status()).toBe(409)
  expect((await late.json()).code).toBe('creation_conflict')
  expect(await matches(page)).toMatchObject([{ ...draft, quantity: 18 }])
})

test('a stale create after a remote reset retires the old form and its draft', async ({
  page,
  context,
}) => {
  await fill(page)
  const other = await context.newPage()
  await other.goto('/')
  await openReset(other)
  await button(other, 'Reset orders').click()
  await expect(other.getByText('Demo data restored')).toBeVisible()
  const rejected = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/orders'),
  )
  await button(page, 'Create order').click()
  expect((await rejected).status()).toBe(409)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/Workspace reset in another tab/)).toBeVisible()
  await expect(button(page, 'Resume draft')).toHaveCount(0)
  await button(page, 'New order').click()
  await expect(page.getByLabel('Product name')).toHaveValue('')
  await page.getByLabel('Product name').fill('Fresh')
  await expect(quantity(page)).toHaveValue('')
  await expect(page.getByLabel('Due date', { exact: true })).toHaveValue('')
  expect(await matches(page)).toEqual([])
})

import { test as guest, expect, type Page } from '@playwright/test'
import { test, snapshot } from './fixture'
import AxeBuilder from '@axe-core/playwright'
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name })
const reconnect = (p: Page) => p.evaluate(() => window.dispatchEvent(new Event('online')))
async function audits(p: Page) {
  const result = await new AxeBuilder({ page: p }).analyze()
  expect(result.violations.map((x) => [x.id, x.nodes.map((n) => n.target)])).toEqual([])
}

guest(
  'sign in rejects invalid credentials, blocks duplicates and signs out',
  async ({ page }, info) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    await expect(button(page, 'Sign in')).toBeEnabled()
    await audits(page)
    await page.screenshot({ path: info.outputPath('login.png') })
    await button(page, /Production backlog/).click()
    await page.getByLabel('Password').fill('invalid')
    await button(page, 'Sign in').click()
    await expect(page.getByRole('alert')).toContainText('Incorrect')
    await button(page, /Production backlog/).click()
    let count = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/api/login')) count++
    })
    await button(page, 'Sign in').evaluate((el) => {
      if (!(el instanceof HTMLButtonElement)) throw Error('Expected sign-in button')
      el.click()
      el.click()
    })
    await expect(page.locator('.order').first()).toBeVisible()
    await expect(page.locator('.order')).toHaveCount(
      (await snapshot(page)).orders.filter((o) => o.status !== 'Completed').length,
    )
    expect(count).toBe(1)
    await page.reload()
    await expect(page.locator('.order').first()).toBeVisible()
    await expect(page.locator('.order')).toHaveCount(
      (await snapshot(page)).orders.filter((o) => o.status !== 'Completed').length,
    )
    await audits(page)
    await button(page, /Demo workspaces/).click()
    await button(page, 'Sign out').click()
    await expect(button(page, 'Sign in')).toBeEnabled()
    expect((await page.request.get('/api/orders')).status()).toBe(401)
  },
)

test('A8 expiry isolates drafts and cross-tab switching restores the owner', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await button(page, 'New order').click()
  await page.getByLabel('Product name').fill('Private draft')
  await page.keyboard.press('Escape')
  await context.clearCookies()
  await reconnect(page)
  await expect(button(page, 'Sign in')).toBeEnabled()
  await button(page, /Routine production/).click()
  await button(page, 'Sign in').click()
  await expect(page.locator('.account')).toContainText('Routine production')
  await expect(button(page, 'Resume draft')).toHaveCount(0)
  const other = await context.newPage()
  await other.goto('/')
  await button(other, /Demo workspaces/).click()
  await button(other, /^Production backlog/).click()
  await expect(page.locator('.account')).toContainText('Production backlog')
  await button(page, 'Resume draft').click()
  await expect(page.getByLabel('Product name')).toHaveValue('Private draft')
})

test('invalid snapshot leaves the verified queue locked until recovery', async ({ page }) => {
  await page.goto('/')
  const cap = page.getByLabel(/Status for Bearing cap/)
  await expect(cap).toBeEnabled()

  const data = await snapshot(page)
  data.orders.push(data.orders[0]!)
  await page.route(
    '**/api/orders',
    (r) => r.fulfill({ json: data, headers: { 'X-API-Version': '1.0.0' } }),
    { times: 1 },
  )
  await reconnect(page)
  await expect(cap).toBeDisabled()
  await expect(page.locator('.order')).toHaveCount(11)
  await button(page, 'Check again').click()
  await expect(cap).toBeEnabled()
})

test('server day rollover retains selected order as outside results', async ({ page }) => {
  const data = await snapshot(page)
  await page.goto('/')
  await button(page, /^Due today/).click()
  await button(page, /Steel bracket MO/).click()
  data.workspace.businessDate = new Date(Date.parse(data.workspace.businessDate) + 86400000)
    .toISOString()
    .slice(0, 10)
  await page.route('**/api/orders', (r) =>
    r.fulfill({ json: data, headers: { 'X-API-Version': '1.0.0' } }),
  )
  await reconnect(page)
  await expect(page.locator('.product')).toContainText('Flange coupling')
  await expect(page.getByRole('dialog')).toContainText('Outside the current results')
})

test('remote update waits for a search pause, preserving text and focus', async ({
  page,
  context,
}) => {
  await page.goto('/')
  const other = await context.newPage()
  await other.goto('/')
  const cap = (p: Page) => p.getByLabel(/Status for Bearing cap/)
  await cap(other).selectOption('In progress')
  await expect(cap(other)).toHaveValue('In progress')
  const search = page.getByLabel('Search orders')
  await search.fill('Bear')
  const poll = page.waitForResponse('**/api/orders')
  await reconnect(page)
  await poll
  await expect(cap(page)).toHaveValue('Pending')
  await expect(cap(page)).toHaveValue('In progress')
  await expect(search).toHaveValue('Bear')
  await expect(search).toBeFocused()
})

test('same account recovers a committed request after a reload without a second POST', async ({
  page,
}) => {
  await page.goto('/')
  await button(page, 'New order').click()
  await page.getByLabel('Product name').fill('Rotor insert')
  await page.getByLabel('Quantity', { exact: true }).fill('355')
  await page.getByLabel('Due date', { exact: true }).fill('2026-02-02')
  const before = await snapshot(page)
  let posts = 0
  await page.route('**/api/orders', async (r) => {
    if (r.request().method() !== 'POST') return r.continue()
    posts++
    await r.fetch()
    await r.abort()
  })
  await page.route('**/api/orders?lookup=creation', (r) => r.abort(), { times: 1 })
  await button(page, 'Create order').click()
  await expect(page.getByText('Save unconfirmed', { exact: true })).toBeVisible()
  await page.reload()
  await button(page, 'Resume draft').click()
  await expect(page.getByText(/Saved as MO-/)).toBeVisible()
  expect(posts).toBe(1)
  const after = await snapshot(page)
  expect(after.workspace.revision).toBe(before.workspace.revision + 1)
  expect(after.orders.filter((o) => o.product === 'Rotor insert')).toHaveLength(1)
})

test('a stale session assertion cannot expose a switched workspace to a delayed poll', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.account')).toContainText('Production backlog')
  const before = await snapshot(page)
  const current = await (await page.request.get('/api/session')).json()
  const { username, password } = current.accounts[1]
  const login = await page.request.post('/api/login', {
    headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': current.csrfToken },
    data: { username, password },
  })
  expect(login.ok()).toBe(true)
  const rejected = page.waitForResponse(
    (r) => r.url().endsWith('/api/orders') && r.status() === 403,
  )
  await reconnect(page)
  await rejected
  await expect(page.locator('.account')).toContainText('Routine production')
  await expect(page.locator('[data-order="' + before.orders[0]!.id + '"]')).toHaveCount(0)
})

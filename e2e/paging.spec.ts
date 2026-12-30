import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { transaction } from '../server/database.ts'
import { create } from '../server/orders.ts'
import { test, expect, type Page, snapshot, reset, createOrder } from './fixture'

// Bulk setup goes through the real order operation in one transaction on the
// disposable Playwright database. All UI reads and edits use the HTTP server.
async function backlog(page: Page, active = 64) {
  const { workspace, orders } = await snapshot(page)
  expect(orders.filter((o) => o.status !== 'Completed')).toHaveLength(11)
  const path = realpathSync(join(process.env.SUDU_E2E_DIR!, 'orders.sqlite'))
  if (!path.startsWith(realpathSync(tmpdir()) + sep)) throw new Error('Temporary database required')
  const db = new DatabaseSync(path)
  const due = new Date(Date.parse(workspace.businessDate) + 90 * 86400000)
    .toISOString()
    .slice(0, 10)
  let newest = 0
  try {
    transaction(db, () => {
      const row = db
        .prepare('SELECT generation, revision FROM workspaces WHERE id = ?')
        .get(workspace.id)
      expect(row).toMatchObject({ generation: workspace.generation, revision: workspace.revision })
      for (let i = 0; i < active - 11; i++) {
        newest = create(db, workspace, randomUUID(), { product: 'Shaft ' + i, quantity: 50, due })
          .order.id
      }
    })
  } finally {
    db.close()
  }
  await page.goto('/')
  await expect(page.locator('.order')).toHaveCount(25)
  return { newest, valve: orders.find((o) => o.product === 'Valve housing')!.id }
}

test('page through grouped results without duplicates and search all rows', async ({ page }) => {
  const { newest, valve } = await backlog(page)
  const rows = page.locator('.order')
  const ids = () => rows.evaluateAll((orders) => orders.map((o) => o.getAttribute('data-order')))
  const all = await ids()
  await page.getByRole('button', { name: 'Next page', exact: true }).click()
  all.push(...(await ids()))
  await page.getByRole('button', { name: 'Next results page' }).click()
  await expect(rows).toHaveCount(14)
  all.push(...(await ids()))
  expect(new Set(all).size).toBe(64)
  await expect(page.getByRole('button', { name: 'Next page', exact: true })).toBeDisabled()
  await page.getByLabel('Search orders').fill('MO-' + valve)
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Valve housing')
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByLabel('Order results page')).toHaveValue('Page 1')
  await page.getByLabel('Order results page').selectOption('Page 3')
  await page.getByLabel('Sort orders').selectOption('Order ID')
  await expect(rows.first()).toHaveAttribute('data-order', String(newest))
})

for (const width of [1280, 768, 375]) {
  test('inspector follows order 26 and returns focus at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await backlog(page)
    await page.locator('.product').last().click()
    await page.getByRole('button', { name: 'Next order' }).click()
    await expect(page.getByRole('dialog')).toContainText('26 of 64')
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.locator('.product').first()).toBeFocused()
    await expect(page.getByLabel('Order results page')).toHaveValue('Page 2')
  })
}

test('last-page completion clamps the page and Undo returns to the restored order', async ({
  page,
}) => {
  await backlog(page, 51)
  await page.getByLabel('Order results page').selectOption('Page 3')
  const id = await page.locator('.order').getAttribute('data-order')
  await page.locator('.order select').selectOption('Completed')
  await expect(page.getByLabel('Order results page')).toHaveValue('Page 2')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Order results page')).toHaveValue('Page 3')
  await expect(page.locator('.order')).toHaveAttribute('data-order', id!)
  await expect(page.locator('.product')).toBeFocused()
})

test('1,000 and 10,000 order queues keep rendering bounded and allow direct lookup', async ({
  page,
}) => {
  const { newest } = await backlog(page, 997)
  await expect(page.getByRole('navigation', { name: 'Order pages', exact: true })).toContainText(
    '1–25 of 997',
  )
  await page.getByLabel('Search orders').fill('MO-' + newest)
  await expect(page.locator('.order')).toHaveCount(1)
  await page.goto('about:blank')
  await reset(page)
  await backlog(page, 9997)
  await page.getByLabel('Order results page').selectOption('Page 400')
  await expect(page.locator('.order')).toHaveCount(22)
  await expect(page.getByRole('navigation', { name: 'Order pages', exact: true })).toContainText(
    '9,976–9,997 of 9,997',
  )
})

test('matching search keeps the inspector on page two and restores row focus', async ({ page }) => {
  await backlog(page)
  const chooser = page.getByLabel('Order results page')
  const search = page.getByLabel('Search orders')
  await chooser.selectOption('Page 2')
  const row = page.locator('.order').first()
  const id = await row.getAttribute('data-order')
  const product = page.locator('[data-order="' + id + '"] .product')
  for (const term of ['MO-', ' ']) {
    await product.click()
    await search.fill(term)
    await expect(search).toBeFocused()
    await expect(page.getByRole('dialog')).toContainText('26 of')
    await expect(chooser).toHaveValue('Page 2')
    await expect(page.locator('.order[aria-current=true]')).toHaveAttribute('data-order', id!)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(product).toBeFocused()
  }
  await product.click()
  await search.fill('MO-' + id)
  await expect(page.getByRole('dialog')).toContainText('1 of 1')
  await search.clear()
  await expect(chooser).toHaveValue('Page 2')
  await expect(search).toBeFocused()
  await search.fill('Valve housing')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(search).toBeFocused()
  await search.clear()
  await expect(chooser).toHaveValue('Page 1')
})

test('explicit navigation closes details and preserves the chosen page', async ({ page }) => {
  await backlog(page)
  await page.locator('.product').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const chooser = page.getByLabel('Order results page')
  await chooser.selectOption('Page 3')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(chooser).toHaveValue('Page 3')
  await expect(chooser).toBeFocused()
})

test('live reorder carries a selected job across the page boundary', async ({ page }) => {
  await backlog(page)
  const last = page.locator('.order').last()
  const id = await last.getAttribute('data-order')
  await last.locator('.product').click()
  await expect(page.getByRole('dialog')).toContainText('25 of 64')
  await createOrder(page, { product: 'Expedite', quantity: 100, due: '2000-01-01' })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByRole('dialog')).toContainText('26 of 65')
  await expect(page.getByLabel('Order results page')).toHaveValue('Page 2')
  await expect(page.locator('.order[aria-current=true]')).toHaveAttribute('data-order', id!)
  await page.getByRole('button', { name: 'Close', exact: true }).press('Escape')
  await expect(page.locator('[data-order="' + id + '"] .product')).toBeFocused()
})

test('an outside-results preview becomes an ordinary selection when it re-enters the queue', async ({
  page,
}) => {
  await backlog(page)
  const search = page.getByLabel('Search orders')
  await search.fill('Valve housing')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('New order').click()
  await page.getByLabel('Product name').fill('Seal ring')
  await page.getByLabel('Quantity', { exact: true }).fill('12')
  await page.getByLabel('Due date', { exact: true }).fill('2027-01-04')
  await button('Create order').click()
  await button('View order').click()
  await expect(page.getByRole('dialog')).toContainText('Outside the current results')
  await search.fill('Seal ring')
  await expect(page.getByRole('dialog')).toContainText('1 of 1')
  await search.fill('Valve housing')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(search).toBeFocused()
})

import { test, expect, type Page, snapshot } from './fixture'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Valve housing')).toBeVisible()
})

test('one group cannot change the saved grouping preference', async ({ page }) => {
  const search = page.getByLabel('Search orders')
  const group = page.getByRole('button', { name: 'Group by urgency' })
  await group.click()
  await search.fill('Valve')
  await expect(group).toBeDisabled()
  await expect(group).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.scope')).toHaveText('Active · 1 of 11 orders')
  await search.fill('shaft')
  await expect(group).toHaveAttribute('aria-pressed', 'false')
  await group.click()
  await expect(page.locator('.group')).toHaveCount(2)
  await expect(page.locator('.group.today')).toHaveCount(0)
  await search.clear()
  await expect(page.locator('.group')).toContainText(['Overdue', 'Due today', 'Upcoming'])
})

test('completed orders use real due dates in both directions', async ({ page }) => {
  await page.getByRole('button', { name: /^Completed/ }).click()
  const sort = page.getByLabel('Sort orders')
  await expect(sort).toHaveValue('Due date')
  await expect(sort.locator('option', { hasText: 'Priority' })).toHaveCount(0)
  await expect(page.locator('.product').first()).toHaveAccessibleName(/^Bearing block MO-\d+$/)
  await page.getByRole('button', { name: 'Sort descending' }).click()
  await expect(page.locator('.product').first()).toHaveAccessibleName(/^Spacer ring MO-\d+$/)
})

test('recovery keeps keyboard focus on a usable control', async ({ page }) => {
  const search = page.getByLabel('Search orders')
  const filter = page.getByLabel('Filter by status')
  await filter.selectOption('Pending')
  await page.getByRole('button', { name: 'Clear status filter' }).click()
  await expect(filter).toBeFocused()
  await search.fill('missing')
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Edit search' }).click()
  await expect(search).toBeFocused()
  await page.keyboard.type('shaft')
  await expect(search).toHaveValue('shaft')
  await search.fill('missing')
  await page.getByRole('button', { name: 'Show all orders' }).press('Enter')
  await expect(page.getByRole('region', { name: 'Order results' })).toBeFocused()
})

test('orders with the same product have unique names across layouts', async ({ page }) => {
  await page.getByRole('button', { name: 'New order' }).click()
  await page.getByLabel('Product name').fill('Valve housing')
  await page.getByLabel('Quantity', { exact: true }).fill('42')
  await page.getByLabel('Due date', { exact: true }).fill('2027-01-01')
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('button', { name: /^Valve housing MO-/ })).toHaveCount(2)
  const matching = (await snapshot(page)).orders.filter((o) => o.product === 'Valve housing')
  expect(matching).toHaveLength(2)
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 850 })
    for (const { id } of matching) {
      await expect(
        page.getByRole('button', { name: 'Valve housing MO-' + id, exact: true }),
      ).toBeVisible()
    }
  }
})

test('order tools fit at doubled root text size', async ({ page }) => {
  await page.addStyleTag({ content: 'html {font-size:200%}' })
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 701, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(page.getByRole('button', { name: 'Group by urgency' })).toBeInViewport({
      ratio: 1,
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

async function openTools(page: Page, width: number) {
  await page.setViewportSize({ width, height: 850 })
  const toggle = page.getByRole('button', { name: 'Filters and sort' })
  if (width === 375) await toggle.click()
}

test('search keeps sort controls in place and announces one result count', async ({ page }) => {
  const sort = page.getByLabel('Sort orders')
  const search = page.getByLabel('Search orders')
  for (const width of [1280, 1024, 768, 375]) {
    await openTools(page, width)
    await search.fill('shaft')
    const initial = await sort.boundingBox()
    await search.fill('valve')
    await expect(page.locator('.scope')).toHaveText('Active · 1 of 11 orders')
    await expect(page.locator('.note')).not.toContainText('1 order')
    expect(await sort.boundingBox()).toEqual(initial)
    await search.fill('missing')
    expect(await sort.boundingBox()).toEqual(initial)
    await search.clear()
    await expect(page.locator('.note')).toContainText('11 orders')
  }
})

test('enlarged view picker keeps all six views and follows rotation', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addStyleTag({ content: 'html{font-size:200%}' })
  const view = page.getByLabel('Order view', { exact: true })
  await expect(view.locator('option')).toHaveCount(6)
  await expect(page.locator('.order').first()).toBeInViewport({ ratio: 1 })
  await view.selectOption('Completed')
  await expect(page.locator('.order')).toHaveCount(3)
  await expect(page.getByLabel('Sort orders')).toHaveValue('Due date')
  await view.selectOption('Past due')
  await expect(page.locator('.order')).toHaveCount(3)
  await page.setViewportSize({ width: 812, height: 375 })
  await expect(page.getByRole('button', { name: /^Past due/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: /^In progress/ }).click()
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(view).toHaveValue('In progress')
})

test('today outranks future batches through grouping, completion and Undo', async ({ page }) => {
  const products = page.locator('.product')
  const steel = products.nth(3)
  const group = page.getByRole('button', { name: 'Group by urgency' })
  await expect(steel).toHaveAccessibleName(/^Steel bracket MO-\d+$/)
  await expect(products.nth(4)).toHaveAccessibleName(/^Motor casing MO-\d+$/)
  await group.click()
  await expect(page.locator('.group')).toHaveCount(0)
  await expect(steel).toHaveAccessibleName(/^Steel bracket MO-\d+$/)
  await group.click()
  await page.getByLabel(/Status for Steel bracket/).selectOption('Completed')
  await expect(page.locator('.group.today')).toHaveCount(0)
  await expect(products.nth(3)).toHaveAccessibleName(/^Motor casing MO-\d+$/)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.group.today')).toHaveCount(1)
  await expect(steel).toHaveAccessibleName(/^Steel bracket MO-\d+$/)
})

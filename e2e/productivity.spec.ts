import { test, expect, snapshot } from './fixture'

test('landscape supports direct comparison and survives rotation with the same order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: /Valve housing/ }).click()
  await expect(dialog).toBeVisible()
  await expect(page.locator('dialog:modal')).toHaveCount(0)
  const heading = page.getByRole('columnheader', { name: 'Quantity' })
  expect(
    await heading.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      return r.getClientRects().length
    }),
  ).toBe(1)
  const motor = page.getByRole('button', { name: /Motor casing/ })
  await motor.click()
  await expect(dialog).toContainText(
    'MO-' + (await snapshot(page)).orders.find((o) => o.product === 'Motor casing')!.id,
  )
  await expect(page.getByLabel(/Status for Motor casing/)).toHaveValue('Pending')
  await page.getByLabel(/Status for Bearing cap/).selectOption('In progress')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(dialog).toContainText('Bearing cap restored to Pending')
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(page.locator('dialog:modal')).toContainText('Motor casing')
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.locator('dialog.docked')).toContainText('Motor casing')
  await page.keyboard.press('Escape')
  await expect(motor).toBeFocused()
})

test('collapsed controls disclose active constraints and recover from an empty queue', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  const tools = page.getByRole('button', { name: 'Filters and sort' })
  await expect(tools).toHaveAttribute('aria-expanded', 'false')
  await tools.click()
  const filter = page.getByLabel('Filter by status')
  await filter.selectOption('Pending')
  await page.getByLabel('Sort orders').selectOption('Quantity')
  await tools.click()
  await page.getByLabel('Search orders').fill('shaft')
  await expect(page.locator('.scope')).toContainText('Quantity ↓')
  const clear = page.getByRole('button', { name: 'Clear status filter, Pending' })
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(tools).toBeFocused()
  await expect(tools).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('Search orders')).toHaveValue('shaft')
  await expect(page.locator('.order')).toHaveCount(2)
  await expect(page.locator('.scope')).toContainText('Quantity ↓')
  await tools.click()
  await filter.selectOption('Pending')
  await tools.click()
  await expect(page.locator('.order')).toHaveCount(1)
  await page.getByLabel('Search orders').fill('Drive shaft')
  await page.getByRole('button', { name: 'Remove status filter' }).click()
  await expect(filter).toBeFocused()
  await expect(tools).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Sort orders')).toHaveValue('Quantity')
  await expect(page.getByRole('button', { name: /Drive shaft/ })).toBeVisible()
})

test('text enlargement switches the landscape inspector to a scrollable dialog', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/')
  await page.getByRole('button', { name: /Valve housing/ }).click()
  await page.addStyleTag({ content: 'html{font-size:200%}' })
  await expect(page.locator('dialog:modal')).toContainText('Valve housing')
  const box = page.locator('.inspection .choice')
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('explanation follows the priority order, scope and completion state', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/')
  await page.getByRole('button', { name: /Motor casing/ }).click()
  const explanation = page.locator('.comparison')
  await expect(explanation).toContainText('Ahead of Flange coupling (61)')
  await expect(explanation).toContainText('Batch size +23 · Urgency −5')
  await expect(page.getByRole('button', { name: 'Next order' })).toBeInViewport({ ratio: 1 })
  const sort = page.getByLabel('Sort orders')
  await sort.selectOption('Quantity')
  await expect(explanation).toHaveCount(0)
  await sort.selectOption('Priority')
  await page.getByLabel('Search orders').fill('Motor')
  await expect(explanation).toHaveCount(0)
  await page.getByLabel('Search orders').clear()
  await page.getByLabel('Filter by status').selectOption('Pending')
  await expect(explanation).toContainText('Flange coupling (61)')
  await page.getByLabel('Filter by status').selectOption('All statuses')
  await expect(explanation).toContainText('Flange coupling (61)')
  await page.getByLabel('Order status', { exact: true }).selectOption('Completed')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: /^Completed/ }).click()
  await page.getByRole('button', { name: /Motor casing/ }).click()
  await expect(page.locator('.reason')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toContainText('Completed orders have no active priority')
})

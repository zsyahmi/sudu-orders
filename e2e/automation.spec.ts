import { test, expect, snapshot, createOrder, type Page } from './fixture'
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name })
const quantity = (p: Page) => p.getByLabel('Quantity', { exact: true })
async function submit(page: Page, name: string, units: number, repeat: boolean) {
  const { orders, workspace } = await snapshot(page)
  if (repeat) {
    await button(page, /Motor casing MO/).click()
    await button(page, 'Repeat order').click()
    await expect(quantity(page)).toHaveValue('5000')
  } else {
    await button(page, 'New order').click()
    await page.getByLabel('Product name').fill(name)
    await expect(quantity(page)).toHaveValue('')
  }
  if (!repeat || units !== 5000) await quantity(page).fill(String(units))
  const due = page.getByLabel('Due date', { exact: true })
  await expect(due).toHaveValue('')
  await due.fill(workspace.businessDate)
  await button(page, 'Create order').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const after = await snapshot(page)
  expect(after.orders).toHaveLength(orders.length + 1)
  expect(after.orders.slice(1)).toEqual(orders)
  expect(after.orders[0]).toMatchObject({
    product: name,
    quantity: units,
    due: workspace.businessDate,
    status: 'Pending',
  })
  expect(after.workspace.revision).toBe(workspace.revision + 1)
  await expect(page.locator('[data-order="' + after.orders[0]!.id + '"]')).toBeVisible()
}

test('A1 unfamiliar item starts blank', async ({ page }) => {
  await page.goto('/')
  await submit(page, 'Machined die', 300, false)
  await expect(button(page, /Machined die MO/)).toHaveCount(1)
})

for (const units of [5000, 600])
  for (const repeat of [true, false])
    test('A2/A3 Motor casing ' + units + ' repeat=' + repeat, async ({ page }) => {
      await page.goto('/')
      await submit(page, 'Motor casing', units, repeat)
      await expect(button(page, /Motor casing MO/)).toHaveCount(2)
    })

test('A4 interruption keeps independent work after a modified repeat', async ({ page }) => {
  await page.goto('/')
  await button(page, 'New order').click()
  await page.getByLabel('Product name').fill('Steel bracket')
  await quantity(page).fill('2000')
  await button(page, 'Save for later').click()
  await submit(page, 'Motor casing', 600, true)
  await page.reload()
  await button(page, 'Resume draft').click()
  await expect(page.getByLabel('Product name')).toHaveValue('Steel bracket')
  await expect(quantity(page)).toHaveValue('2000')
})

test('A5 three independent changes survive reload and Undo', async ({ page }) => {
  await page.goto('/')
  for (const [product, status] of [
    ['Bearing cap', 'In progress'],
    ['Drive shaft', 'Pending'],
    ['Valve housing', 'Pending'],
  ] as const) {
    await page.getByLabel(new RegExp('Status for ' + product)).selectOption(status)
    await expect(page.locator('.feedback').first()).toContainText(product)
  }
  await page.reload()
  await button(page, /Bearing cap MO/).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel(/Status for Bearing cap/).first()).toHaveValue('Pending')
  await expect
    .poll(async () => (await snapshot(page)).orders.slice(0, 3).map((o) => o.status))
    .toEqual(['Pending', 'Pending', 'Pending'])
})

test('equal priority uses the earlier permanent number', async ({ page }) => {
  const { orders } = await snapshot(page)
  const { product, quantity, due, id } = orders.find((o) => o.product === 'Bearing cap')!
  const other = await createOrder(page, { product, quantity, due })
  await page.goto('/')
  await expect(
    page.locator('[data-order="' + id + '"],[data-order="' + other.id + '"]'),
  ).toHaveText([new RegExp(String(id)), new RegExp(String(other.id))])
})

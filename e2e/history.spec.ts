import {
  test,
  expect,
  type Page,
  snapshot,
  login,
  reset,
  createOrder,
  completeOrder,
} from './fixture'

async function setup(page: Page) {
  const original = (await snapshot(page)).orders.find((o) => o.product === 'Steel bracket')!
  const latest = await createOrder(page, {
    product: original.product,
    quantity: 320,
    due: original.due,
  })
  await completeOrder(page, latest)
  await page.goto('/')
  await expect(page.locator('[data-order="' + original.id + '"]')).toBeVisible()
  return { original, latest }
}

test('choose latest by keyboard, retain an edited draft and clear the source on rename', async ({
  page,
}) => {
  const { latest } = await setup(page)
  const product = page.getByLabel('Product name'),
    qty = page.getByLabel('Quantity', { exact: true })
  await page.getByRole('button', { name: 'New order' }).click()
  await product.fill('Ste')
  const suggestion = page.getByRole('button', {
    name: new RegExp('Steel bracket.*MO-' + latest.id + '.*320 units'),
  })
  await expect(suggestion).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(suggestion).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(qty).toBeFocused()
  await expect(qty).toHaveValue('320')
  await qty.fill('2000')
  await page.reload()
  await page.getByRole('button', { name: 'Resume draft' }).click()
  await expect(page.locator('.draft-info')).toContainText('MO-' + latest.id)
  await expect(qty).toHaveValue('2000')
  await product.fill('Alloy bracket')
  await expect(page.locator('.draft-info')).not.toContainText('MO-' + latest.id)
  await page.reload()
  await page.getByRole('button', { name: 'Resume draft' }).click()
  await expect(page.locator('.draft-info')).not.toContainText('MO-' + latest.id)
  await expect(qty).toHaveValue('2000')
})

test('older explicit repeat and separate workspace never inherit the new quantity', async ({
  page,
}) => {
  const { original, latest } = await setup(page)
  await page.getByRole('button', { name: 'Steel bracket MO-' + original.id, exact: true }).click()
  await page.getByRole('button', { name: 'Repeat order' }).click()
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('50')
  await expect(page.getByLabel('Due date', { exact: true })).toHaveValue('')
  await expect(page.locator('.draft-info')).toContainText('MO-' + original.id)
  await page.keyboard.press('Escape')
  await login(page, 1)
  const other = (await reset(page)).orders.find((o) => o.product === 'Steel bracket')!
  await page.reload()
  await page.getByRole('button', { name: 'New order' }).click()
  await page.getByLabel('Product name').fill('Ste')
  await expect(page.locator('.suggestions')).toContainText('MO-' + other.id)
  await expect(page.locator('.suggestions')).not.toContainText('MO-' + latest.id)
  await page.getByLabel('Quantity', { exact: true }).fill('75')
  await page.getByLabel('Product name').fill('Steel bracket')
  await expect(page.locator('.suggestions')).toHaveCount(0)
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('75')
})

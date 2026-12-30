import { expect, test } from '@playwright/test'

test('local API reference renders all seven operations with no external requests', async ({
  page,
}) => {
  const external: string[] = []
  page.on('request', (req) => {
    if (req.url().startsWith('http') && new URL(req.url()).hostname !== '127.0.0.1')
      external.push(req.url())
  })
  await page.goto('/docs')
  await expect(page.locator('.opblock')).toHaveCount(7)
  await page.locator('#operations-default-changeStatus .opblock-summary').click()
  await expect(page.getByText('X-Generation', { exact: false }).first()).toBeVisible()
  expect(external).toEqual([])
})

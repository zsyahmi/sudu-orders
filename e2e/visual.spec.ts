import { test, expect, type Page, snapshot } from './fixture'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

// F17.1's reference PNGs contain a fixed business date and sequential demo IDs.
// Check live values first. Substitute only those labels during pixel comparison,
// then restore the original DOM before any further user interaction.
async function compareFrozen(
  page: Page,
  file: string,
  { workspace, orders }: Awaited<ReturnType<typeof snapshot>>,
) {
  const labels: Record<string, string> = {}
  const delta = Date.parse('2026-12-30') - Date.parse(workspace.businessDate)
  const today = dateFormat.format(Date.parse(workspace.businessDate))
  await expect(page.locator('body')).toContainText(today + ' · MYT')
  labels[today] = dateFormat.format(Date.parse('2026-12-30'))
  for (const [index, order] of orders.entries()) {
    if (order.status === 'Completed') continue
    const row = page.locator('[data-order="' + order.id + '"]')
    await expect(row.locator('.product')).toHaveAccessibleName(order.product + ' MO-' + order.id)
    const date = dateFormat.format(Date.parse(order.due))
    await expect(row).toContainText(date)
    labels['MO-' + order.id] = 'MO-' + (1048 - index)
    labels[date] = dateFormat.format(Date.parse(order.due) + delta)
  }
  const edits = await page.evaluateHandle((labels) => {
    const changes: [Node, string][] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const original = node.nodeValue!
      const normalized = original.replace(
        /MO-\d+|\d{1,2} [A-Za-z]+ \d{4}/g,
        (match) => labels[match] ?? match,
      )
      if (original !== normalized) {
        changes.push([node, original])
        node.nodeValue = normalized
      }
    }
    return changes
  }, labels)
  try {
    await expect(page).toHaveScreenshot(file)
  } finally {
    await edits.evaluate((changes) => {
      for (const [node, value] of changes) node.nodeValue = value
    })
    await edits.dispose()
  }
}

const layouts = [
  ['desktop', 1280, 850, 9],
  ['landscape', 1024, 768, 7],
  ['portrait', 768, 1024, 11],
  ['phone', 375, 812, 5],
] as const

for (const [name, width, height, minimum] of layouts) {
  for (const theme of ['light', 'dark'] as const) {
    const label = name + '-' + theme

    test.describe(label, () => {
      test.use({
        viewport: { width, height },
        hasTouch: name !== 'desktop',
        locale: 'en-US',
        timezoneId: 'Asia/Kuala_Lumpur',
        colorScheme: theme,
      })

      test('queue density and inspection from a part illustration', async ({ page }) => {
        const current = await snapshot(page)
        const valve = current.orders.find((o) => o.product === 'Valve housing')!
        await page.goto('/')
        const rows = page.locator('.order')
        const product = page.getByRole('button', { name: /^Valve housing/ })
        await expect(rows).toHaveCount(11)
        await expect(product).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await page.mouse.move(1, 1)
        const visible = await rows.evaluateAll(
          (items) =>
            items.filter((item) => {
              const rect = item.getBoundingClientRect()
              return rect.top >= 0 && rect.bottom <= innerHeight
            }).length,
        )
        expect(visible).toBeGreaterThanOrEqual(minimum)
        await expect(rows.locator('.product .part[aria-hidden=true]')).toHaveCount(11)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        await compareFrozen(page, label + '-queue.png', current)

        await product.locator('.part').click()
        await expect(page.getByRole('dialog')).toContainText('MO-' + valve.id)
        await page.mouse.move(1, 1)
        await compareFrozen(page, label + '-inspector.png', current)
        await page.keyboard.press('Escape')
        await expect(product).toBeFocused()
      })
    })
  }
}

test('an 80-character product wraps beside its picture at the narrowest width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  await page.getByRole('button', { name: 'New order' }).click()
  const name = 'P'.repeat(80)
  await page.getByLabel('Product name').fill(name)
  await page.getByLabel('Quantity', { exact: true }).fill('24')
  await page.getByLabel('Due date', { exact: true }).fill('2027-01-04')
  await page.getByRole('button', { name: 'Create order' }).click()
  const item = page.getByRole('button', { name })
  await expect(item.locator('.part')).toBeVisible()
  const bounds = await item.evaluate((button) => {
    const text = button.querySelector('span')!.getBoundingClientRect()
    const picture = button.querySelector('svg')!.getBoundingClientRect()
    return { gap: text.left - picture.right, overflow: button.scrollWidth - button.clientWidth }
  })
  expect(bounds.gap).toBeGreaterThan(0)
  expect(bounds.overflow).toBe(0)
  await item.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText(name)
})

import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Browser } from '@playwright/test'
import express from 'express'
import type { components } from '../api/generated.ts'
import { createApp } from '../server/app.ts'
import { openDatabase, transaction } from '../server/database.ts'
import { create } from '../server/orders.ts'

// An optional matching local Playwright installation can use its bundled browser revisions.
const { expect, firefox, webkit }: typeof import('@playwright/test') = await import(
  process.env.PLAYWRIGHT_TEST_MODULE || '@playwright/test'
)
async function check(browser: Browser, width: number) {
  const dir = mkdtempSync(join(tmpdir(), 'sudu-browser-'))
  const db = openDatabase(join(dir, 'orders.sqlite'))
  const server = createServer()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    const origin = 'http://127.0.0.1:' + addr.port
    const midnight = Math.ceil((Date.now() + 28800000) / 86400000) * 86400000 - 28800000
    let now = midnight - 1000
    const app = await createApp({
      db,
      now: () => now,
      origin,
      demo: true,
      secret: randomBytes(32).toString('hex'),
    })
    db.exec("UPDATE sqlite_sequence SET seq=1000000000 WHERE name='orders'")
    app.use(express.static(resolve('dist'), { dotfiles: 'deny' }))
    server.on('request', app)
    const page = await browser.newPage({
      baseURL: origin,
      timezoneId: width === 375 ? 'America/Los_Angeles' : 'Asia/Tokyo',
      viewport: { width, height: width === 375 ? 812 : 850 },
      reducedMotion: 'reduce',
    })
    try {
      page.setDefaultTimeout(7500)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      const snapshot = async (): Promise<components['schemas']['Snapshot']> => {
        const response = await page.request.get('/api/orders')
        assert.equal(response.status(), 200)
        return response.json()
      }
      await page.goto('/')
      await page.getByRole('button', { name: /Production backlog/ }).click()
      await page.getByRole('button', { name: 'Sign in' }).click()
      const rows = page.locator('.order')
      await expect(rows).toHaveCount(11)
      const product = 'Cross browser part'
      const { workspace } = await snapshot()
      await page.getByRole('button', { name: 'New order' }).click()
      await page.getByLabel('Product name').fill(product)
      await page.getByLabel('Quantity', { exact: true }).fill('42')
      await page.getByLabel('Due date', { exact: true }).fill(workspace.businessDate)
      await page.getByRole('button', { name: 'Create order' }).click()
      await expect(rows).toHaveCount(12)
      const created = (await snapshot()).orders.filter((o) => o.product === product)
      assert.equal(created.length, 1)
      const order = created[0]!
      assert.equal(order.id, 1000000001)
      assert.equal(order.quantity, 42)
      assert.equal(order.status, 'Pending')
      await page.reload()
      const row = page.locator('[data-order="' + order.id + '"]')
      await row.locator('select').selectOption('Completed')
      await expect(rows).toHaveCount(11)
      const saved = async () => (await snapshot()).orders.find((o) => o.id === order.id)!
      assert.equal((await saved()).status, 'Completed')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(rows).toHaveCount(12)
      assert.equal((await saved()).version, order.version + 2)
      assert.equal((await saved()).status, 'Pending')
      transaction(db, () => {
        for (let i = 0; i < 52; i++)
          create(db, workspace, randomUUID(), {
            product: 'Shaft ' + i,
            quantity: 50,
            due: workspace.businessDate,
          })
      })
      await page.reload()
      await expect(rows).toHaveCount(25)
      await page.locator('.product').last().click()
      await page.getByRole('button', { name: 'Next order' }).click()
      await expect(page.getByRole('dialog')).toContainText('26 of 64')
      await page.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.locator('.product').first()).toBeFocused()
      await expect(page.getByLabel('Order results page')).toHaveValue('Page 2')
      await page.getByRole('button', { name: 'Next page', exact: true }).click()
      await expect(rows).toHaveCount(14)
      await page.getByLabel('Search orders').fill(product)
      await expect(rows).toHaveCount(1)
      await expect(row).toBeVisible()
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.getByRole('button', { name: /Demo workspaces/ }).click()
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
      if (process.env.SUDU_SHOTS)
        await page.screenshot({
          path: join(process.env.SUDU_SHOTS, browser.browserType().name() + width + '.png'),
        })
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'New order' }).click()
      await page.getByLabel('Product name').fill('Night shift')
      const due = page.getByLabel('Due date', { exact: true })
      await due.fill(workspace.businessDate)
      const warning = page.getByText(/will start overdue/)
      await expect(warning).toHaveCount(0)
      now = midnight + 1000
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await expect(warning).toBeVisible()
      await expect(due).toHaveValue(workspace.businessDate)
      await expect(page.getByLabel('Product name')).toHaveValue('Night shift')
      await page.context().clearCookies()
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
      await expect(rows).toHaveCount(0)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  } finally {
    server.closeAllConnections()
    server.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
for (const engine of [firefox, webkit]) {
  const browser = await engine.launch()
  try {
    for (const width of [1280, 375]) {
      console.log(engine.name(), browser.version(), width)
      try {
        await check(browser, width)
        console.log('passed')
      } catch (error) {
        console.error(error)
        process.exitCode = 1
      }
    }
  } finally {
    await browser.close()
  }
}

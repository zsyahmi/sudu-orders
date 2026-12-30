import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, expect, type Page } from '@playwright/test'
import express from 'express'
import { createApp } from '../server/app.ts'
import { openDatabase, transaction } from '../server/database.ts'
import { create, list, workspace } from '../server/orders.ts'

const smoke = process.argv.includes('--smoke')
const count = 10
const period = smoke ? 8000 : 60000
const actions = ['create', 'status', 'undo', 'create', 'status'] as const
const round = (ms: number) => Number(ms.toFixed(2))
const emit = (data: unknown) => console.log(JSON.stringify(data))
type Write = {
  begin: number
  attempts: number
  transactionMs: number
  apiMs: number
  status: number
}

async function measure(page: Page, action: (typeof actions)[number], product: string, due: string) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  if (action === 'create') {
    await button('New order').click()
    await page.getByLabel('Product name').fill(product)
    await page.getByLabel('Quantity', { exact: true }).fill('42')
    await page.getByLabel('Due date', { exact: true }).fill(due)
  }
  const target =
    action === 'status'
      ? page.locator('.order').filter({ hasText: product }).locator('select')
      : button(action === 'create' ? 'Create order' : 'Undo')
  const status = action === 'status' ? 'In progress' : 'Pending'
  // Start on the actual control event. Exclude setup, form entry, driver round trips and pacing.
  await target.evaluate(
    (el, { action, product, status }) => {
      performance.clearMarks()
      performance.clearResourceTimings()
      el.addEventListener(
        action === 'status' ? 'change' : 'click',
        () => {
          performance.mark('input')
          function check() {
            const row = Array.from(document.querySelectorAll<HTMLElement>('.order')).find((o) =>
              o.textContent?.includes(product),
            )
            const field = row?.querySelector('select')
            if (
              !row ||
              !row.getClientRects().length ||
              !field ||
              field.disabled ||
              field.value !== status ||
              (action !== 'undo' &&
                !document.querySelector('.feedback [role=status]')?.textContent?.includes(product))
            ) {
              requestAnimationFrame(check)
              return
            }
            performance.mark('confirmed', { detail: row.dataset.order })
            requestAnimationFrame(() => performance.mark('paint'))
          }
          requestAnimationFrame(check)
        },
        { capture: true, once: true },
      )
    },
    { action, product, status },
  )
  if (action === 'status') await target.selectOption(status)
  else await target.click()
  await page.waitForFunction(() => performance.getEntriesByName('paint').length > 0, null, {
    timeout: 10000,
  })
  return page.evaluate(() => {
    const mark = (name: string) => performance.getEntriesByName(name)[0] as PerformanceMark
    const start = mark('input').startTime
    const requests = (
      performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    ).filter((e) => e.startTime >= start && new URL(e.name).pathname.startsWith('/api/orders'))
    return {
      id: Number(mark('confirmed').detail),
      dom: mark('confirmed').startTime - start,
      paint: mark('paint').startTime - start,
      requests: requests.length,
      first: requests[0]?.duration,
    }
  })
}

const dist = () =>
  readFileSync('dist/index.html', 'utf8').match(/src="\/assets\/(index-.*?\.js)"/)?.[1]
const asset = dist()
assert(asset)
const browser = await chromium.launch({ channel: 'chrome' })
const dir = mkdtempSync(join(tmpdir(), 'sudu-confirm-'))
const db = openDatabase(join(dir, 'orders.sqlite'))
const server = createServer()
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const app = await createApp({ db, origin, demo: true, secret: randomBytes(32).toString('hex') })
  app.use(express.static(resolve('dist')))
  const owners = db.prepare('SELECT id,name FROM accounts ORDER BY id').all()
  assert.equal(owners.length, 2)
  const spaces = owners.map((owner) => workspace(db, Number(owner.id), Date.now()))
  transaction(db, () => {
    for (const w of spaces) {
      for (let i = 14; i < 1000; i++)
        create(db, w, randomUUID(), { product: 'Shaft ' + i, quantity: 50, due: '2099-01-01' })
      assert.equal(list(db, w).length, 1000)
    }
  })
  const writes: Write[] = []
  const reads: Record<string, number> = {}
  const active = new AsyncLocalStorage<Write>()
  // Observe only order transactions in this disposable DB, retaining native SQL and retry logic.
  const exec = db.exec.bind(db)
  db.exec = (sql) => {
    const trace = active.getStore()
    if (trace && sql === 'BEGIN IMMEDIATE') {
      trace.attempts++
      trace.begin = performance.now()
    }
    exec(sql)
    if (trace && sql === 'COMMIT') trace.transactionMs = performance.now() - trace.begin
  }
  server.on('request', (req, res) => {
    if (req.method === 'GET' && req.url === '/api/orders')
      res.on('finish', () => {
        const key = String(res.statusCode)
        reads[key] = (reads[key] ?? 0) + 1
      })
    if (!req.url?.startsWith('/api/orders') || !['PATCH', 'POST'].includes(req.method ?? ''))
      return app(req, res)
    const start = performance.now()
    const trace = { begin: 0, attempts: 0, transactionMs: 0, apiMs: 0, status: 0 }
    writes.push(trace)
    res.on('finish', () => {
      trace.apiMs = performance.now() - start
      trace.status = res.statusCode
    })
    active.run(trace, () => app(req, res))
  })
  const errors: string[] = []
  const pages: Page[] = []
  for (let i = 0; i < count; i++) {
    const page = await browser.newPage({
      baseURL: origin,
      viewport: { width: 1280, height: 850 },
      reducedMotion: 'reduce',
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    await page.getByRole('button', { name: new RegExp(String(owners[i % 2]!.name)) }).click()
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.locator('.order')).toHaveCount(25)
    pages.push(page)
  }
  assert.equal(
    new Set(
      await Promise.all(
        pages.map(
          async (p) => (await p.context().cookies()).find((c) => c.name === 'sudu_session')?.value,
        ),
      ),
    ).size,
    count,
  )
  const samples = { create: [] as number[], status: [] as number[], undo: [] as number[] }
  emit({
    asset,
    chrome: browser.version(),
    node: process.version,
    sqlite: process.versions.sqlite,
    cpu: cpus()[0]?.model,
    count,
    period,
    initialOrders: 1000,
  })
  const start = performance.now()
  const at = (ms: number) => wait(Math.max(0, start + ms - performance.now()))
  const baseline = { ...reads }
  let retries = 0
  for (const [tick, action] of actions.entries()) {
    for (const [i, page] of pages.entries()) {
      await at(period * (tick + (i + 0.5) / count))
      const w = spaces[i % 2]!
      const product = 'Batch ' + i + ' part ' + Math.floor(tick / 3)
      const before = writes.length
      const sample = await measure(page, action, product, w.businessDate).catch(async (error) => {
        const state = await page.evaluate(
          (product) => ({
            event: performance.getEntriesByName('input').length,
            rendered: !!document.querySelector('[aria-label^="' + product + ' MO-"]'),
            feedback: document
              .querySelector('.feedback [role=status]')
              ?.textContent?.includes(product),
            alerts: Array.from(document.querySelectorAll('[role=alert]')).map((o) =>
              o.textContent?.slice(0, 100),
            ),
            dialog: !!document.querySelector('dialog[open]'),
            hidden: document.hidden,
          }),
          product,
        )
        console.error({
          session: i,
          action,
          state,
          db: list(db, w)
            .filter((o) => o.product === product)
            .map((o) => o.status),
          responses: writes.slice(before).map((w) => w.status),
        })
        throw error
      })
      const attempts = writes.slice(before)
      const last = attempts.at(-1)!
      assert.equal(last.status, action === 'create' ? 201 : 200)
      assert(last.transactionMs > 0 && sample.first !== undefined)
      const matches = list(db, w).filter((o) => o.product === product)
      assert.equal(matches.length, 1)
      const order = matches[0]!
      assert.equal(order.id, sample.id)
      assert.equal(order.status, action === 'status' ? 'In progress' : 'Pending')
      assert.equal(order.version, (tick % 3) + 1)
      assert.equal(order.quantity, 42)
      assert.equal(order.due, w.businessDate)
      const locks = attempts.reduce((total, w) => total + w.attempts, 0) - attempts.length
      retries += locks + attempts.length - 1
      samples[action].push(sample.paint)
      emit({
        session: i,
        action,
        paintMs: round(sample.paint),
        domMs: round(sample.dom),
        firstRequestMs: round(sample.first),
        apiMs: round(last.apiMs),
        transactionMs: round(last.transactionMs),
        orderRequests: sample.requests,
        writeRetries: attempts.length - 1,
        lockRetries: locks,
      })
    }
  }
  await at(period * actions.length)
  const elapsedMs = round(performance.now() - start)
  assert.equal(dist(), asset)
  assert.deepEqual(errors, [])
  for (const [i, w] of spaces.entries()) {
    assert.equal(list(db, w).length, 1000 + count)
    assert.equal(workspace(db, Number(owners[i]!.id), Date.now()).revision, 986 + (count * 5) / 2)
  }
  assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  for (const [action, rows] of Object.entries(samples)) {
    rows.sort((a, b) => a - b)
    const p = (q: number) => round(rows[Math.ceil(q * rows.length) - 1]!)
    emit({ action, n: rows.length, p50: p(0.5), p95: p(0.95), max: p(1) })
  }
  emit({
    elapsedMs,
    retries,
    reads: Object.fromEntries(
      Object.entries(reads).map(([key, n]) => [key, n - (baseline[key] ?? 0)]),
    ),
    checks: 'passed',
  })
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
  db.close()
  rmSync(dir, { recursive: true, force: true })
}

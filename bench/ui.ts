// Run against a fresh production build. No external origin or existing database is accepted.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from '@playwright/test'
import express from 'express'
import type { components } from '../api/generated.ts'
import { createApp } from '../server/app.ts'
import { openDatabase, transaction } from '../server/database.ts'
import { create, list, update, workspace } from '../server/orders.ts'

type Session = components['schemas']['Session']

async function authenticate(page: Page, origin: string) {
  const response = await page.request.get(origin + '/api/session')
  assert.equal(response.status(), 200)
  const { accounts, csrfToken }: Session = await response.json()
  const { username, password } = accounts.find((a) => a.name === 'Production backlog')!
  const signed = await page.request.post(origin + '/api/login', {
    headers: { Origin: origin, 'X-CSRF-Token': csrfToken },
    data: { username, password },
  })
  assert.equal(signed.status(), 200)
  const { identity }: Session = await signed.json()
  assert(identity)
  return identity.accountId
}

function summarize(values: number[]) {
  values.sort((a, b) => a - b)
  const percentile = (p: number) => Number(values[Math.ceil(p * values.length) - 1]!.toFixed(1))
  return { n: values.length, p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) }
}

async function interactions(page: Page) {
  // Time inside Chrome to exclude driver round trips. Every action must change
  // the visible result IDs and restore the original queue when reversed.
  const samples = await page.evaluate(async () => {
    const search = document.querySelector<HTMLInputElement>('[aria-label="Search orders"]')!
    const filter = document.querySelector<HTMLSelectElement>('[aria-label="Filter by status"]')!
    const sort = document.querySelector<HTMLSelectElement>('[aria-label="Sort orders"]')!
    const ids = () =>
      Array.from(document.querySelectorAll<HTMLElement>('.order'), (row) => row.dataset.order).join(
        ',',
      )
    const original = ids()
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()))
    async function measure(
      control: HTMLInputElement | HTMLSelectElement,
      value: string,
      restore: boolean,
    ) {
      const start = performance.now()
      control.value = value
      control.dispatchEvent(new Event(control === search ? 'input' : 'change', { bubbles: true }))
      await frame()
      await frame()
      const elapsed = performance.now() - start
      if (control.value !== value || (ids() === original) !== restore)
        throw Error('Unexpected queue after ' + control.getAttribute('aria-label'))
      if (!restore) {
        const rows = Array.from(document.querySelectorAll<HTMLElement>('.order'))
        if (control === search && (rows.length !== 1 || !rows[0]?.textContent?.includes(value)))
          throw Error('Unexpected search result')
        if (
          control === filter &&
          (!rows.length || rows.some((row) => row.querySelector('select')?.value !== value))
        )
          throw Error('Unexpected filtered status')
        if (control === sort) {
          const quantities = rows.map((row) =>
            Number(row.querySelector('.qty')?.textContent?.replace(/\D/g, '')),
          )
          if (
            !quantities.length ||
            quantities.some((qty, i) => !qty || (i > 0 && qty > quantities[i - 1]!))
          )
            throw Error('Unexpected quantity sort')
        }
      }
      return elapsed
    }
    const times: Record<string, number[]> = {}
    for (const [name, control, value] of [
      ['search', search, 'Valve housing'],
      ['filter', filter, 'Pending'],
      ['sort', sort, 'Quantity'],
    ] as const) {
      const initial = control.value
      const durations: number[] = []
      for (let i = 0; i < 21; i++) {
        const apply = await measure(control, value, false)
        const undo = await measure(control, initial, true)
        if (i) durations.push(apply, undo)
      }
      times[name] = durations
    }
    return times
  })
  return Object.fromEntries(
    Object.entries(samples).map(([name, values]) => [name, summarize(values)]),
  )
}

type Profile = 'demo' | 'mixed' | 'all-active'

// Use the same product, quantity and deadline sequences in each pair.
// Convert completed work into in-progress work for the all-active case.
function populate(
  db: ReturnType<typeof openDatabase>,
  w: ReturnType<typeof workspace>,
  size: number,
  profile: Profile,
) {
  const existing = list(db, w)
  assert.equal(existing.length, 14)
  if (profile === 'demo') return
  const parts = [
    'Gear assembly',
    'Steel support bracket',
    'Drive shaft',
    'Bearing plate',
    'Motor casing',
    'Machined coupling',
    'Pump cover',
  ]
  const start = Date.parse(w.businessDate)
  transaction(db, () => {
    for (let i = 0; i < size; i++) {
      const order =
        existing[i] ??
        create(db, w, randomUUID(), {
          product: parts[i % parts.length] + ' · ' + (20 + (i % 13) * 5) + ' mm',
          quantity: 1 + ((i * 73) % 5000),
          due: new Date(start + ((i % 37) - 6) * 86400000).toISOString().slice(0, 10),
        }).order
      const status =
        i % 2 ? 'Pending' : profile === 'mixed' && i % 10 >= 6 ? 'Completed' : 'In progress'
      if (order.status !== status)
        update(db, w, order.id, { version: order.version, status, mutationId: randomUUID() })
    }
  })
}

async function run(browser: Browser, size: number, profile: Profile) {
  const dir = mkdtempSync(join(tmpdir(), 'sudu-ui-'))
  const db = openDatabase(join(dir, 'orders.sqlite'))
  const server = createServer()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const origin = 'http://127.0.0.1:' + address.port
    const app = await createApp({ db, origin, demo: true, secret: randomBytes(32).toString('hex') })
    app.use(express.static(resolve('dist'), { dotfiles: 'deny' }))
    server.on('request', app)
    const initial: number[] = []
    const active = profile === 'demo' ? 11 : profile === 'mixed' ? size * 0.8 : size
    const mounted = Math.min(25, active)
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 850 },
        reducedMotion: 'reduce',
        timezoneId: 'Asia/Kuala_Lumpur',
      })
      try {
        const owner = await authenticate(page, origin)
        const w = workspace(db, owner, Date.now())
        if (!i) populate(db, w, size, profile)
        const orders = list(db, w)
        assert.equal(orders.length, size)
        const pending = orders.filter((o) => o.status === 'Pending').length
        assert.equal(orders.filter((o) => o.status !== 'Completed').length, active)
        if (profile !== 'demo') assert.equal(pending, size / 2)
        await page.goto(origin, { waitUntil: 'commit' })
        await page.waitForFunction(
          (expected) =>
            document.querySelectorAll('.order').length === expected &&
            document.querySelector('input[type=search]:enabled'),
          mounted,
        )
        const ms = await page.evaluate(async () => {
          await document.fonts.ready
          await new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          )
          return performance.now()
        })
        const activeCount = await page
          .getByRole('button', { name: /^Active/ })
          .locator('span')
          .textContent()
        assert.equal(Number(activeCount?.replaceAll(',', '')), active)
        initial.push(ms)
        if (i === 4) {
          const measured = await interactions(page)
          const actual = await page.locator('.order').count()
          assert.equal(actual, mounted)
          const queue = summarize(initial)
          const withinTargets =
            queue.max <= 2000 && Object.values(measured).every((row) => row.p95 <= 200)
          console.log(
            JSON.stringify({
              profile,
              size,
              active,
              pending,
              mounted: actual,
              queue,
              ...measured,
              withinTargets,
            }),
          )
          if (size <= 1000 && !withinTargets) process.exitCode = 1
        }
      } finally {
        await page.close()
      }
    }
  } finally {
    server.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

const html = readFileSync('dist/index.html', 'utf8')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  console.log(
    JSON.stringify({
      node: process.version,
      chrome: browser.version(),
      os: process.platform,
      cpu: cpus()[0]?.model,
      units: 'ms',
      assets: html.match(/\/assets\/[^"]+\.(?:js|css)/g),
    }),
  )
  await run(browser, 14, 'demo')
  for (const size of [1000, 10000]) {
    await run(browser, size, 'mixed')
    await run(browser, size, 'all-active')
  }
  assert.equal(readFileSync('dist/index.html', 'utf8'), html, 'Build changed during benchmark')
} finally {
  await browser.close()
}

import { randomUUID } from 'node:crypto'
import { test as base, expect, type Page, type BrowserContext } from '@playwright/test'
import type { components } from '../api/generated.ts'

export { expect, type Page }
type Schema = components['schemas']

async function session(page: Page) {
  const response = await page.request.get('/api/session')
  expect(response.status()).toBe(200)
  const { identity, accounts, csrfToken }: Schema['Session'] = await response.json()
  const origin = new URL(response.url())
  if (origin.hostname !== '127.0.0.1') throw new Error('Use an isolated local test server')
  return { identity, accounts, headers: { Origin: origin.origin, 'X-CSRF-Token': csrfToken } }
}

export async function login(page: Page, index = 0): Promise<Schema['Session']> {
  const { accounts, headers } = await session(page)
  const { username, password } = accounts[index]!
  const response = await page.request.post('/api/login', { headers, data: { username, password } })
  expect(response.status()).toBe(200)
  return response.json()
}

export async function snapshot(page: Page): Promise<Schema['Snapshot']> {
  const response = await page.request.get('/api/orders')
  expect(response.status()).toBe(200)
  return response.json()
}

async function scope(page: Page) {
  const { headers } = await session(page)
  const { workspace } = await snapshot(page)
  return {
    revision: workspace.revision,
    headers: {
      ...headers,
      'X-Workspace-Id': String(workspace.id),
      'X-Generation': String(workspace.generation),
    },
  }
}

export async function reset(page: Page): Promise<Schema['Snapshot']> {
  const { headers, revision } = await scope(page)
  const response = await page.request.post('/api/demo/reset', { headers, data: { revision } })
  expect(response.status()).toBe(200)
  return response.json()
}

export async function createOrder(page: Page, data: Schema['Draft']): Promise<Schema['Order']> {
  const { headers } = await scope(page)
  const response = await page.request.post('/api/orders', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data,
  })
  expect(response.status()).toBe(201)
  return (await response.json()).order
}

export async function completeOrder(page: Page, { id, version }: Schema['Order']) {
  const { headers } = await scope(page)
  const response = await page.request.patch('/api/orders/' + id, {
    headers,
    data: { status: 'Completed', version, mutationId: randomUUID() },
  })
  expect(response.status()).toBe(200)
}

// Reuse only the worker's authentication to respect the real login rate limiter.
// Each test still gets a fresh browser context and a fresh generation.
let cookies: Awaited<ReturnType<BrowserContext['cookies']>> = []
export const test = base.extend({
  page: async ({ page }, use) => {
    if (!process.env.SUDU_E2E_DIR) throw new Error('Isolated test data directory required')
    if (cookies.length) await page.context().addCookies(cookies)
    if (!cookies.length || (await session(page)).identity?.name !== 'Production backlog') {
      await login(page)
      cookies = await page.context().cookies()
    }
    await reset(page)
    await use(page)
  },
})

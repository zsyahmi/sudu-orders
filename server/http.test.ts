// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { components } from '../api/generated.ts'
import { createApp } from './app.ts'
import { openDatabase } from './database.ts'

import { Ajv } from 'ajv'
import contract from '../api/openapi.json' with { type: 'json' }
const ajv = new Ajv()
for (const [name, schema] of Object.entries(contract.components.schemas)) {
  ajv.addSchema(schema, '#/components/schemas/' + name)
}
type Schema = components['schemas']
type Headers = Record<string, string>
const origin = 'http://localhost:3000'
const draft = { product: 'Motor casing', quantity: 5000, due: '2024-02-29' }
const start = Date.parse('2026-12-30T15:59:00Z')
let clock: number
let directory: string
let db: ReturnType<typeof openDatabase>
let server: Server
let base: string

async function startServer(settings: { origin?: string; trustedProxyIps?: string } = {}) {
  db = openDatabase(join(directory, 'orders.sqlite'))
  const app = await createApp({
    db,
    secret: 'a'.repeat(64),
    origin,
    now: () => clock,
    demo: true,
    ...settings,
  })
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')
  base = 'http://127.0.0.1:' + address.port + '/api/'
}

async function stopServer() {
  if (server?.listening)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  if (db?.isOpen) db.close()
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'sudu-http-'))
  clock = start
  await startServer()
})
afterEach(async () => {
  await stopServer()
  rmSync(directory, { recursive: true, force: true })
})

async function send(path: string, options: RequestInit) {
  const response = await fetch(base + path, options)
  const route = '/api/' + path.split('?')[0]!.replace(/^orders\/\d+$/, 'orders/{id}')
  const operation = contract.paths[route as keyof typeof contract.paths] as Record<
    string,
    { responses: Record<string, { content?: Record<string, { schema: object }> }> }
  >
  const responses = operation[(options.method ?? 'GET').toLowerCase()]!.responses
  const spec = responses[response.status] ?? responses.default!
  expect(response.headers.get('x-api-version')).toBe(contract.info.version)
  if (spec.content) {
    const media = response.headers.get('content-type')?.split(';')[0]
    const schema = spec.content[media!]!.schema
    const valid = ajv.validate(schema, await response.clone().json())
    if (!valid) throw Error(ajv.errorsText())
  } else expect(await response.clone().text()).toBe('')
  return response
}

function get(path: string, headers: Headers = {}) {
  return send(path, { headers })
}

function write(path: string, headers: Headers, body?: unknown) {
  return send(path, {
    method: path.startsWith('orders/') ? 'PATCH' : 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function cookie(response: Response) {
  const key = response.headers.get('set-cookie')?.split(';')[0]
  if (!key?.startsWith('sudu_session=')) throw new Error('Missing session cookie')
  return key
}

async function signIn(index = 0): Promise<Headers> {
  const initial = await get('session')
  const { accounts, csrfToken } = (await initial.json()) as Schema['Session']
  const { username, password } = accounts[index]!
  const response = await write(
    'login',
    { Cookie: cookie(initial), 'X-CSRF-Token': csrfToken },
    { username, password },
  )
  expect(response.status).toBe(200)
  expect(cookie(response)).not.toBe(cookie(initial))
  const signed = (await response.json()) as Schema['Session']
  expect(signed.identity?.name).toBe(accounts[index]!.name)
  return { Cookie: cookie(response), 'X-CSRF-Token': signed.csrfToken }
}

async function snapshot(headers: Headers) {
  const response = await get('orders', headers)
  expect(response.status).toBe(200)
  return (await response.json()) as Schema['Snapshot']
}

function scoped(auth: Headers, w: Schema['Workspace']): Headers {
  return { ...auth, 'X-Workspace-Id': String(w.id), 'X-Generation': String(w.generation) }
}

test('session, same-origin and CSRF checks precede mutations and logout revokes the cookie', async () => {
  expect((await get('orders')).status).toBe(401)
  const auth = await signIn()
  const before = await snapshot(auth)
  const headers = { ...scoped(auth, before.workspace), 'Idempotency-Key': randomUUID() }
  expect(
    (await write('orders', { ...headers, Origin: 'https://different.example' }, draft)).status,
  ).toBe(403)
  expect((await write('orders', { ...headers, 'X-CSRF-Token': 'invalid' }, draft)).status).toBe(403)
  expect(await snapshot(auth)).toEqual(before)
  expect((await write('logout', auth)).status).toBe(204)
  expect((await get('orders', auth)).status).toBe(401)
})

test('invalid drafts never change workspace state or consume creation keys', async () => {
  const auth = await signIn()
  const before = await snapshot(auth)
  const headers = { ...scoped(auth, before.workspace), 'Idempotency-Key': randomUUID() }
  for (const change of [
    { quantity: 0 },
    { quantity: 0.5 },
    { due: '2025-02-29' },
    { product: '   ' },
    { status: 'Completed' },
  ]) {
    const result = await write('orders', headers, { ...draft, ...change })
    expect(result.status).toBe(422)
  }
  expect(await snapshot(auth)).toEqual(before)
  expect((await write('orders', headers, draft)).status).toBe(201)
})

test('polling respects workspace midnight and cannot extend idle expiry', async () => {
  const auth = await signIn()
  const initial = await get('orders', auth)
  const first = (await initial.json()) as Schema['Snapshot']
  expect(first.workspace.businessDate).toBe('2026-12-30')
  const tag = initial.headers.get('etag')
  expect(tag).toBeTruthy()
  const conditional = { ...auth, 'If-None-Match': tag! }
  expect((await get('orders', conditional)).status).toBe(304)
  clock += 60_000
  const next = await get('orders', conditional)
  expect(next.status).toBe(200)
  expect(next.headers.get('etag')).not.toBe(tag)
  expect(await next.json()).toEqual({
    ...first,
    workspace: { ...first.workspace, businessDate: '2026-12-31' },
  })
  const again = { ...auth, 'If-None-Match': next.headers.get('etag')! }
  clock = start + 30 * 60_000 - 1
  expect((await get('orders', again)).status).toBe(304)
  clock++
  expect((await get('orders', again)).status).toBe(401)
})

test('simultaneous same-key posts produce one durable order and one revision across restarts', async () => {
  const auth = await signIn()
  const before = await snapshot(auth)
  const key = randomUUID()
  const headers = { ...scoped(auth, before.workspace), 'Idempotency-Key': key }
  const lookup = 'orders?lookup=creation'
  expect(await (await get(lookup, headers)).json()).toEqual({
    workspace: before.workspace,
    order: null,
  })
  const responses = await Promise.all([
    write('orders', headers, draft),
    write('orders', headers, draft),
  ])
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201])
  const [first, second] = await Promise.all(
    responses.map((r) => r.json() as Promise<Schema['Result']>),
  )
  expect(first!.order).toEqual(second!.order)
  expect(first!.replayed).not.toBe(second!.replayed)
  expect(first!.workspace.revision).toBe(before.workspace.revision + 1)
  const conflict = await write('orders', headers, { ...draft, quantity: 600 })
  expect(conflict.status).toBe(409)
  await stopServer()
  await startServer()
  expect(await (await get(lookup, headers)).json()).toEqual({
    workspace: first!.workspace,
    order: first!.order,
  })
  expect(db.prepare('SELECT id FROM orders WHERE creation_key=?').all(key)).toEqual([
    { id: first!.order.id },
  ])
  expect((await snapshot(auth)).orders).toHaveLength(before.orders.length + 1)
})

test('two sessions race one version, then only a reviewed Undo can restore it', async () => {
  const a = await signIn()
  const b = await signIn()
  const { workspace } = await snapshot(a)
  const headers = { ...scoped(a, workspace), 'Idempotency-Key': randomUUID() }
  const created = (await (await write('orders', headers, draft)).json()) as Schema['Result']
  const path = 'orders/' + created.order.id
  const attempts = await Promise.all(
    [a, b].map((auth, i) =>
      write(path, scoped(auth, workspace), {
        version: created.order.version,
        mutationId: randomUUID(),
        status: i ? 'Completed' : 'In progress',
      }),
    ),
  )
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 409])
  const winner = (await attempts.find((r) => r.status === 200)!.json()) as Schema['Result']
  const retry = await write('orders', headers, draft)
  expect(await retry.json()).toEqual({ ...winner, replayed: true })
  const undo = { version: winner.order.version, mutationId: randomUUID(), status: 'Pending' }
  const restored = (await (
    await write(path, scoped(a, workspace), undo)
  ).json()) as Schema['Result']
  expect(restored.order).toMatchObject({
    status: 'Pending',
    version: created.order.version + 2,
    lastMutationId: undo.mutationId,
  })
  expect(await (await write(path, scoped(a, workspace), undo)).json()).toEqual({
    ...restored,
    replayed: true,
  })
  expect(restored.workspace.revision).toBe(workspace.revision + 3)
})

test('stale reset requires reconfirmation and reset fences off old submissions across accounts', async () => {
  const a = await signIn()
  const b = await signIn(1)
  const { workspace } = await snapshot(a)
  const untouched = await snapshot(b)
  const headers = scoped(a, workspace)
  const submit = { ...headers, 'Idempotency-Key': randomUUID() }
  const result = (await (await write('orders', submit, draft)).json()) as Schema['Result']
  const foreign = scoped(b, untouched.workspace)
  const unknown = await write('orders/' + result.order.id, foreign, {
    status: 'Completed',
    version: 1,
    mutationId: randomUUID(),
  })
  expect(unknown.status).toBe(404)
  expect((await write('demo/reset', headers, { revision: workspace.revision })).status).toBe(409)
  expect((await snapshot(a)).orders).toContainEqual(result.order)
  const reset = await write('demo/reset', headers, { revision: result.workspace.revision })
  expect(reset.status).toBe(200)
  const refreshed = (await reset.json()) as Schema['Snapshot']
  expect(refreshed.workspace.generation).toBe(workspace.generation + 1)
  expect((await write('orders', submit, draft)).status).toBe(409)
  expect((await get('orders?lookup=creation', submit)).status).toBe(409)
  expect(await snapshot(a)).toEqual(refreshed)
  expect(await snapshot(b)).toEqual(untouched)
})

test('WAL reads stay available during contention and the waiting writer rechecks expiry', async () => {
  const auth = await signIn()
  const initial = await snapshot(auth)
  const headers = { ...scoped(auth, initial.workspace), 'Idempotency-Key': randomUUID() }
  const other = openDatabase(join(directory, 'orders.sqlite'))
  try {
    other.exec('BEGIN IMMEDIATE')
    const attempted = Promise.withResolvers<void>()
    const execute = db.exec.bind(db)
    const spy = vi.spyOn(db, 'exec').mockImplementation((sql) => {
      if (sql === 'BEGIN IMMEDIATE') attempted.resolve()
      execute(sql)
    })
    const pending = write('orders', headers, draft)
    await attempted.promise
    spy.mockRestore()
    expect(await snapshot(auth)).toEqual(initial)
    clock += 30 * 60_000
    other.exec('ROLLBACK')
    expect((await pending).status).toBe(401)
    expect(
      db.prepare('SELECT id FROM orders WHERE creation_key=?').get(headers['Idempotency-Key']),
    ).toBeUndefined()
  } finally {
    other.close()
  }
})

test('incompatible clients and invalid lookup requests cannot mutate or receive the full list', async () => {
  const auth = await signIn()
  const initial = await snapshot(auth)
  const scopedHeaders = scoped(auth, initial.workspace)
  expect((await get('orders?lookup=creation', scopedHeaders)).status).toBe(400)
  expect(
    (
      await write(
        'orders',
        { ...scopedHeaders, 'X-API-Major': '2', 'Idempotency-Key': randomUUID() },
        draft,
      )
    ).status,
  ).toBe(409)
  expect(await snapshot(auth)).toEqual(initial)
})

test.runIf(process.env.SUDU_RELEASE === '1')(
  'exhausted writer budget returns busy without committing a late write',
  async () => {
    const auth = await signIn()
    const initial = await snapshot(auth)
    const other = openDatabase(join(directory, 'orders.sqlite'))
    try {
      other.exec('BEGIN IMMEDIATE')
      const started = performance.now()
      const response = await write(
        'orders',
        { ...scoped(auth, initial.workspace), 'Idempotency-Key': randomUUID() },
        draft,
      )
      expect(response.status).toBe(503)
      expect(performance.now() - started).toBeLessThan(5250)
      expect((await response.json()).code).toBe('database_busy')
      other.exec('ROLLBACK')
      expect(await snapshot(auth)).toEqual(initial)
    } finally {
      other.close()
    }
  },
  9000,
)

// Drop the next response at the HTTP boundary, after the handler commits. No production fault switch.
function dropNextReply() {
  server.prependOnceListener('request', (_request, response) => {
    response.end = () => {
      response.destroy()
      return response
    }
  })
}
test('lost create, status, Undo and reset replies reconcile using durable evidence', async () => {
  const auth = await signIn()
  const before = await snapshot(auth)
  const headers = scoped(auth, before.workspace)
  const submit = { ...headers, 'Idempotency-Key': randomUUID() }
  dropNextReply()
  await expect(write('orders', submit, draft)).rejects.toThrow(/fetch failed/i)
  const found = (await (await get('orders?lookup=creation', submit)).json()) as Schema['Lookup']
  const created = found.order!
  expect(created).toMatchObject({ ...draft, version: 1 })
  const replay = await (await write('orders', submit, draft)).json()
  expect(replay).toEqual({ ...found, replayed: true })
  const repeated = await snapshot(auth)
  expect(repeated.workspace.revision).toBe(before.workspace.revision + 1)
  expect(repeated.orders.slice(1)).toEqual(before.orders)
  const batches = repeated.orders.filter((o) => o.product === draft.product && o.quantity === 5000)
  expect(new Set(batches.map((o) => o.id)).size).toBe(2)
  for (const [index, status] of ['Completed', 'Pending'].entries()) {
    const change = { version: index + 1, status, mutationId: randomUUID() }
    dropNextReply()
    await expect(write('orders/' + created.id, headers, change)).rejects.toThrow(/fetch failed/i)
    const current = await snapshot(auth)
    expect(current.orders.find((o) => o.id === created.id)).toMatchObject({
      status,
      version: index + 2,
      lastMutationId: change.mutationId,
    })
    expect(current.workspace.revision).toBe(before.workspace.revision + index + 2)
  }
  dropNextReply()
  await expect(
    write('demo/reset', headers, { revision: before.workspace.revision + 3 }),
  ).rejects.toThrow(/fetch failed/i)
  const after = await snapshot(auth)
  expect(after.workspace.generation).toBe(before.workspace.generation + 1)
  expect(after.orders.some((o) => o.id === created.id)).toBe(false)
  expect((await write('orders', submit, draft)).status).toBe(409)
})

test('a correction that wins the transaction cannot be replaced by the delayed original', async () => {
  const auth = await signIn()
  const before = await snapshot(auth)
  const headers = { ...scoped(auth, before.workspace), 'Idempotency-Key': randomUUID() }
  const corrected = { ...draft, quantity: 600 }
  const saved = (await (await write('orders', headers, corrected)).json()) as Schema['Result']
  const late = await write('orders', headers, draft)
  expect(late.status).toBe(409)
  expect((await late.json()).order).toEqual(saved.order)
  const current = await snapshot(auth)
  expect(current.orders).toHaveLength(before.orders.length + 1)
  expect(current.workspace.revision).toBe(before.workspace.revision + 1)
})

test('a stale tab cannot read another account using its previous session assertion', async () => {
  const first = await signIn()
  const second = await signIn(1)
  const result = await get('orders', { ...first, Cookie: second.Cookie! })
  expect(result.status).toBe(403)
  expect(await result.json()).not.toHaveProperty('orders')
})

test('HTTPS configuration sets strict cookies and isolates the login limit behind a known proxy', async () => {
  await stopServer()
  const https = 'https://demo.example'
  await startServer({ origin: https, trustedProxyIps: '127.0.0.1' })
  const initial = await get('session')
  const attributes = initial.headers
    .get('set-cookie')!
    .split(';')
    .slice(1)
    .map((part) => part.trim())
  expect(attributes).toEqual(
    expect.arrayContaining(['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']),
  )
  expect(initial.headers.get('strict-transport-security')).toMatch(/^max-age=/)
  const auth = {
    Cookie: cookie(initial),
    'X-CSRF-Token': (await initial.json()).csrfToken,
    Origin: https,
  }
  // Exercise the limiter with invalid shapes, without performing password verification.
  const attempt = (ip: string) => write('login', { ...auth, 'X-Forwarded-For': ip }, {})
  for (let n = 0; n < 15; n++) expect((await attempt('192.0.2.1')).status).toBe(422)
  expect((await attempt('192.0.2.1')).status).toBe(429)
  expect((await attempt('192.0.2.2')).status).toBe(422)
})

test('unbounded proxy trust cannot be configured', async () => {
  for (const value of ['true', '0.0.0.0/0', '*', '']) {
    await expect(
      createApp({ db, secret: 'a'.repeat(64), origin, demo: false, trustedProxyIps: value }),
    ).rejects.toThrow('TRUSTED_PROXY_IPS')
  }
})

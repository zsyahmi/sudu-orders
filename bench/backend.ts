// Run from the repo root with Node 24.18. Only a disposable loopback server is reachable.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir, cpus } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createApp } from '../server/app.ts'
import { openDatabase, transaction } from '../server/database.ts'
import { login } from '../server/sessions.ts'
import { list, workspace } from '../server/orders.ts'
import type { components } from '../api/generated.ts'

type Schemas = components['schemas']
type Client = {
  headers: Record<string, string>
  scope: number
  tag: string
  order?: Schemas['Order']
}
type Sample = { ms: number; bytes: number }
function summary(rows: Sample[]) {
  const times = rows.map((s) => s.ms).sort((a, b) => a - b)
  const p = (q: number) => Number(times[Math.ceil(q * times.length) - 1]!.toFixed(2))
  return {
    n: times.length,
    p50: p(0.5),
    p95: p(0.95),
    max: p(1),
    bodyBytes: rows.reduce((s, x) => s + x.bytes, 0),
  }
}

async function run(size: number, count: number, duration: number) {
  const directory = mkdtempSync(join(tmpdir(), 'sudu-bench-'))
  const file = join(directory, 'load.sqlite')
  const db = openDatabase(file)
  const origin = 'http://localhost:3000'
  const app = await createApp({ db, origin, demo: true, secret: randomBytes(32).toString('hex') })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const host = 'http://127.0.0.1:' + address.port + '/api/'
    const metrics: Record<string, Sample[]> = {}
    const owners = db.prepare('SELECT id,account_id FROM workspaces ORDER BY id').all()
    assert.equal(owners.length, 2)
    const seed = db.prepare(
      "INSERT INTO orders (workspace_id,generation,creation_key,product,quantity,due) VALUES (?,1,?,?,?,'2027-01-15')",
    )
    transaction(db, () => {
      for (const owner of owners) {
        for (let i = 14; i < size; i++) seed.run(owner.id!, randomUUID(), 'Part ' + i, 1 + i)
      }
    })
    const expected = new Map<number, number>()
    for (const row of db.prepare('SELECT id,workspace_id FROM orders').all())
      expected.set(Number(row.id), Number(row.workspace_id))
    assert.equal(expected.size, size * 2)
    const clients: Client[] = []
    // Prepare real distinct sessions before measurement without rate-limiting a single loopback IP.
    for (let i = 0; i < count; i++) {
      const owner = owners[i % 2]!
      const account = Number(owner.account_id)
      const token = transaction(db, () => login(db, account, '', Date.now()))
      const headers = { Cookie: 'sudu_session=' + token }
      const info = (await (await fetch(host + 'session', { headers })).json()) as Schemas['Session']
      assert.equal(info.identity?.accountId, account)
      clients.push({
        scope: Number(owner.id),
        tag: '',
        headers: {
          ...headers,
          'X-Workspace-Id': String(owner.id),
          'X-Generation': '1',
          'X-CSRF-Token': info.csrfToken,
          Origin: origin,
          'Content-Type': 'application/json',
        },
      })
    }
    assert.equal(new Set(clients.map((c) => c.headers.Cookie)).size, count)
    const changes = new Map<number, number>()
    const increments = (c: Client) => changes.set(c.scope, (changes.get(c.scope) ?? 0) + 1)
    async function request<T>(
      c: Client,
      action: string,
      method: string,
      path: string,
      body?: unknown,
      extra?: Record<string, string>,
    ) {
      const start = performance.now()
      const response = await fetch(host + path, {
        headers: { ...c.headers, ...extra },
        method,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
      const text = await response.text()
      const data: T = text ? JSON.parse(text) : null
      const ms = performance.now() - start
      if (action)
        (metrics[action + ' ' + response.status] ??= []).push({
          ms,
          bytes: Buffer.byteLength(text),
        })
      return { data, status: response.status, etag: response.headers.get('etag') }
    }
    async function poll(c: Client, action: string) {
      const { data, status, etag } = await request<Schemas['Snapshot']>(
        c,
        action,
        'GET',
        'orders',
        undefined,
        c.tag ? { 'If-None-Match': c.tag } : {},
      )
      if (status === 304) {
        assert(c.tag && c.tag === etag)
        return
      }
      assert.equal(status, 200)
      assert(etag)
      assert.equal(data.workspace.id, c.scope)
      assert.equal(data.workspace.generation, 1)
      for (const order of data.orders) {
        // A response for a just-committed creation may arrive before its POST response.
        const scope = expected.get(order.id)
        if (scope === undefined) assert.equal(order.product, 'Run ' + c.scope)
        else assert.equal(scope, c.scope)
      }
      c.tag = etag
    }
    for (const client of clients) await poll(client, '')

    if (!duration) {
      const w = workspace(db, Number(owners[0]!.account_id), Date.now())
      for (let run = 0; run < 20; run++) {
        const mark = performance.now()
        const orders = list(db, w)
        ;(metrics.sqliteList ??= []).push({ ms: performance.now() - mark, bytes: 0 })
        assert.equal(orders.length, size)
        const c = clients[run % count]!
        c.tag = ''
        await poll(c, 'snapshot')
      }
    }
    await Promise.all(clients.map((c) => poll(c, 'unchanged')))
    async function create(c: Client, action = 'create') {
      const draft = { product: 'Run ' + c.scope, quantity: 500, due: '2027-02-01' }
      const extra = { 'Idempotency-Key': randomUUID() }
      const { data, status } = await request<Schemas['Result']>(
        c,
        action,
        'POST',
        'orders',
        draft,
        extra,
      )
      assert.equal(status, 201)
      assert.equal(data.workspace.id, c.scope)
      assert.equal(data.order.status, 'Pending')
      assert.equal(data.replayed, false)
      assert(!expected.has(data.order.id))
      expected.set(data.order.id, c.scope)
      increments(c)
      c.order = data.order
      return { draft, extra }
    }
    async function edit(c: Client, undo = false) {
      const order = c.order!
      const target = undo ? 'Pending' : 'In progress'
      const update = { status: target, mutationId: randomUUID(), version: order.version }
      const { data, status } = await request<Schemas['Result']>(
        c,
        undo ? 'undo' : 'status',
        'PATCH',
        'orders/' + order.id,
        update,
      )
      assert.equal(status, 200)
      assert.equal(data.order.id, order.id)
      assert.equal(data.order.version, order.version + 1)
      assert.equal(data.order.lastMutationId, update.mutationId)
      assert.equal(data.order.status, target)
      assert.equal(data.workspace.id, c.scope)
      c.order = data.order
      increments(c)
    }
    const start = performance.now()
    if (duration) {
      // Schedule by wall time, never silently skip a request or overlap a client's polls.
      const at = (ms: number) => wait(Math.max(0, start + ms - performance.now()))
      await Promise.all(
        clients.flatMap((c, i) => [
          (async () => {
            for (let tick = 0; tick < 10; tick++) {
              await at(30000 * (tick + i / count))
              await poll(c, 'poll')
            }
          })(),
          (async () => {
            for (let tick = 0; tick < 5; tick++) {
              await at(60000 * (tick + (i + 0.5) / count))
              if (tick % 3 === 0) await create(c)
              else await edit(c, tick % 3 === 2)
            }
          })(),
        ]),
      )
      await at(duration)
    } else {
      for (let i = 0; i < Math.ceil(100 / count); i++) {
        await Promise.all(clients.map((c) => create(c)))
        await Promise.all(clients.map((c) => edit(c)))
        await Promise.all(clients.map((c) => edit(c, true)))
      }
    }
    const elapsed = Math.round(performance.now() - start)
    await Promise.all(clients.map((c) => poll(c, 'reconnect')))
    const first = clients[0]!
    const { draft, extra } = await create(first, 'probe')
    const replay = await request<Schemas['Result']>(first, 'replay', 'POST', 'orders', draft, extra)
    assert.equal(replay.status, 200)
    assert.equal(replay.data.replayed, true)
    assert.equal(replay.data.order.id, first.order!.id)
    const competing = await Promise.all(
      ['Completed', 'In progress'].map((status) =>
        request<Schemas['Result']>(first, 'conflictProbe', 'PATCH', 'orders/' + first.order!.id, {
          status,
          version: 1,
          mutationId: randomUUID(),
        }),
      ),
    )
    assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409])
    increments(first)
    const other = clients.find((c) => c.scope !== first.scope)
    if (other) {
      const foreign = await request(other, 'foreign', 'PATCH', 'orders/' + first.order!.id, {
        version: 2,
        status: 'Pending',
        mutationId: randomUUID(),
      })
      assert.equal(foreign.status, 404)
    }
    db.close()
    const verify = openDatabase(file)
    try {
      const saved = verify.prepare('SELECT id,workspace_id FROM orders').all()
      assert.equal(saved.length, expected.size)
      for (const row of saved) assert.equal(expected.get(Number(row.id)), row.workspace_id)
      for (const row of verify.prepare('SELECT id,revision,generation FROM workspaces').all()) {
        assert.equal(row.revision, changes.get(Number(row.id)) ?? 0)
        assert.equal(row.generation, 1)
      }
      assert.equal(verify.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
      assert.equal(verify.prepare('PRAGMA foreign_key_check').all().length, 0)
    } finally {
      verify.close()
    }
    return {
      size,
      sessions: count,
      profile: duration ? 'paced' : 'burst',
      elapsed,
      metrics: Object.fromEntries(
        Object.entries(metrics).map(([name, rows]) => [name, summary(rows)]),
      ),
      checks: 'passed',
    }
  } finally {
    server.closeAllConnections()
    server.close()
    if (db.isOpen) db.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

console.log(
  JSON.stringify({
    node: process.version,
    sqlite: process.versions.sqlite,
    cpu: cpus()[0]?.model,
    platform: process.platform,
  }),
)
if (process.argv.includes('--paced')) {
  const sessions = process.argv.includes('--stress') ? 50 : 10
  console.log(JSON.stringify(await run(1000, sessions, 300000)))
} else
  for (const [size, n] of [
    [14, 1],
    [1000, 10],
    [10000, 10],
    [1000, 50],
  ] as const)
    console.log(JSON.stringify(await run(size, n, 0)))

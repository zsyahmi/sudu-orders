// Run from the repository root. The child processes inherit no bucket or user settings.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { components } from '../api/generated.ts'

type Schema = components['schemas']
const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const address = probe.address()
assert(address && typeof address !== 'string')
const origin = 'http://127.0.0.1:' + address.port
probe.close()
await once(probe, 'close')
const root = mkdtempSync(join(tmpdir(), 'sudu-recovery-'))
const env = {
  DEMO_MODE: 'true',
  PORT: String(address.port),
  APP_SECRET: randomBytes(32).toString('hex'),
  DATA_DIR: join(root, 'source'),
  ORDER_ID_CEILING: '1000000000',
}
function cli(...args: string[]) {
  return execFileSync(process.execPath, ['server/backup-cli.ts', ...args], {
    env,
    encoding: 'utf8',
    timeout: 15000,
  }).trim()
}
async function run<T>(inspect: () => Promise<T>) {
  const child = spawn(process.execPath, ['server/main.ts'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const stopped = once(child, 'exit')
  try {
    await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(15000) }),
      stopped.then(() => {
        throw Error('Server startup failed')
      }),
    ])
    return await inspect()
  } finally {
    child.kill()
    await stopped
  }
}
async function request(
  path: string,
  cookie = '',
  body?: object,
  headers: Record<string, string> = {},
  status = 200,
) {
  const res = await fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  assert.equal(res.status, status)
  return res
}
async function login(index: number) {
  const session = await request('session')
  const info: Schema['Session'] = await session.json()
  const { username, password } = info.accounts[index]!
  const response = await request(
    'login',
    session.headers.getSetCookie()[0]!.split(';')[0],
    { username, password },
    { 'X-CSRF-Token': info.csrfToken },
  )
  const cookie = response.headers.getSetCookie()[0]!.split(';')[0]!
  const data: Schema['Session'] = await response.json()
  const snapshot: Schema['Snapshot'] = await (await request('orders', cookie)).json()
  assert.equal(snapshot.orders.length, 14)
  return { cookie, snapshot, csrf: data.csrfToken }
}
function create(client: Awaited<ReturnType<typeof login>>, generation: number, status = 201) {
  return request(
    'orders',
    client.cookie,
    { product: 'Fixture', quantity: 34, due: '2027-03-21' },
    {
      'X-CSRF-Token': client.csrf,
      'X-Workspace-Id': String(client.snapshot.workspace.id),
      'X-Generation': String(generation),
      'Idempotency-Key': randomUUID(),
    },
    status,
  )
}

try {
  const source = await run(async () => {
    const a = await login(0),
      b = await login(1)
    assert.notEqual(a.snapshot.workspace.id, b.snapshot.workspace.id)
    const name = cli('snapshot')
    const file = join(root, name)
    copyFileSync(join(env.DATA_DIR, 'backups', name), file)
    const lost: Schema['Result'] = await (await create(a, a.snapshot.workspace.generation)).json()
    return { a, b, file, lost: lost.order.id, start: performance.now() }
  })
  rmSync(env.DATA_DIR, { recursive: true })
  env.DATA_DIR = join(root, 'recovered')
  cli('restore', source.file, env.DATA_DIR)
  env.ORDER_ID_CEILING = '2000000000'
  await run(async () => {
    for (const [index, prior] of [source.a, source.b].entries()) {
      await request('orders', prior.cookie, undefined, {}, 401)
      const user = await login(index)
      const { orders, workspace } = user.snapshot
      assert.deepEqual(orders, prior.snapshot.orders)
      assert.equal(workspace.id, prior.snapshot.workspace.id)
      assert.equal(workspace.generation, 1_000_000_001)
      await create(user, prior.snapshot.workspace.generation, 409)
      if (index === 0) {
        const saved: Schema['Result'] = await (await create(user, workspace.generation)).json()
        assert.equal(saved.order.id, 1_000_000_001)
        assert(saved.order.id > source.lost)
      }
    }
    console.log(
      JSON.stringify({
        localRecoveryMs: Math.round(performance.now() - source.start),
        verifiedOrders: 28,
        lostWrites: 1,
      }),
    )
  })
} finally {
  rmSync(root, { recursive: true, force: true })
}

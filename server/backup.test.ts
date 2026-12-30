// @vitest-environment node
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { prepareBackups, restore, snapshot, bucket, type Destination } from './backup.ts'
import { openDatabase, transaction } from './database.ts'
import { login, session } from './sessions.ts'
import { create, list, workspace, reset } from './orders.ts'

let folder: string
let db: ReturnType<typeof openDatabase>
let backupDir: string

beforeEach(async () => {
  vi.stubEnv('ORDER_ID_CEILING', undefined)
  folder = await mkdtemp(join(tmpdir(), 'sudu-drill-'))
  db = openDatabase(join(folder, 'orders.sqlite'))
  backupDir = join(folder, 'backups')
  db.exec(
    "INSERT INTO accounts VALUES (1,'a','fixture','Routine production'),(2,'b','fixture','Production backlog'); INSERT INTO workspaces(account_id) VALUES(1),(2)",
  )
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
  if (db.isOpen) db.close()
  await rm(folder, { recursive: true, force: true })
})
function remoteFixture() {
  const files = new Map<string, Uint8Array>()
  const signal = vi.fn<(success: boolean) => Promise<void>>().mockResolvedValue(undefined)
  const remote: Destination = {
    name: 'test',
    async put(name, data) {
      files.set(name, data.slice())
    },
    async get(name) {
      return files.get(name)!
    },
    signal,
  }
  return { files, signal, remote }
}

test('verified remote restore after source loss fences late requests, revokes sessions and preserves order numbers', async () => {
  vi.stubEnv('ORDER_ID_CEILING', '1000000000')
  const { files, signal, remote } = remoteFixture()
  const w = workspace(db, 1, Date.now())
  const other = workspace(db, 2, Date.now())
  const first = transaction(db, () =>
    create(db, w, 'first', { product: 'Steel', quantity: 15, due: '2026-12-31' }),
  ).order
  const second = transaction(db, () =>
    create(db, other, 'second', { product: 'Steel', quantity: 17, due: '2026-12-31' }),
  ).order
  const token = transaction(db, () => login(db, 1, '', Date.now()))
  const service = await prepareBackups(folder, remote)
  await service.start(db)()
  expect(signal).toHaveBeenCalledWith(true)
  const name = [...files.keys()][0]!
  const later = transaction(db, () =>
    create(db, w, 'later', { product: 'A', quantity: 1, due: '2026-12-31' }),
  ).order
  db.close()
  await rm(backupDir, { recursive: true })
  await rm(join(folder, 'orders.sqlite'))
  const target = join(folder, 'fresh')
  await expect(restore(name, target, later.id, remote)).rejects.toThrow(/allocation range/)
  await restore(name, target, undefined, remote)
  const recovered = openDatabase(join(target, 'orders.sqlite'))
  try {
    const restart = await prepareBackups(target, remote)
    expect(() => restart.start(recovered)).toThrow(/outside configured/)
    vi.stubEnv('ORDER_ID_CEILING', '2000000000')
    await restart.start(recovered)()
    expect(session(recovered, token, Date.now(), false)).toBeNull()
    const fresh = workspace(recovered, 1, Date.now())
    expect(fresh.generation).toBe(1_000_000_001)
    expect(later.id).toBeLessThan(1_000_000_001)
    expect(list(recovered, fresh)).toEqual([first])
    expect(list(recovered, workspace(recovered, 2, Date.now()))).toEqual([second])
    expect(
      transaction(recovered, () =>
        create(recovered, fresh, 'new', { product: 'A', quantity: 1, due: '2026-12-31' }),
      ).order.id,
    ).toBe(1_000_000_001)
  } finally {
    recovered.close()
  }
})

test('restore refuses an existing directory, altered content and a regressed high-water mark', async () => {
  const w = workspace(db, 1, Date.now())
  transaction(db, () => create(db, w, 'k', { product: 'Rotor', quantity: 7, due: '2026-12-31' }))
  const path = join(backupDir, await snapshot(db, backupDir, 'manual'))
  await expect(restore(path, folder, 1)).rejects.toThrow(/EEXIST/)
  await expect(restore(path, join(folder, 'bad-id'), 0)).rejects.toThrow(/high-water/)
  await expect(prepareBackups(join(folder, 'bad-id'), remoteFixture().remote)).rejects.toThrow(
    /Incomplete restore/,
  )
  const local = join(folder, 'local')
  await restore(path, local, 23)
  const recovered = openDatabase(join(local, 'orders.sqlite'))
  try {
    const fresh = workspace(recovered, 1, Date.now())
    expect(fresh.generation).toBeGreaterThan(w.generation)
    expect(
      transaction(recovered, () =>
        create(recovered, fresh, 'second', { product: 'Rotor', quantity: 7, due: '2026-12-31' }),
      ).order.id,
    ).toBe(24)
  } finally {
    recovered.close()
  }
  await writeFile(path, 'corrupt')
  await expect(restore(path, join(folder, 'bad-copy'), 1)).rejects.toThrow(/checksum/)
  expect(list(db, w)).toHaveLength(1)
})

test('daily schedule survives restart, expires only owned files and excludes migration snapshots from heartbeat', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { signal, remote } = remoteFixture()
  const { run } = await prepareBackups(folder, remote)
  await run(db)
  const manual = await snapshot(db, backupDir, 'migration', remote)
  await writeFile(join(backupDir, 'other.sqlite'), 'unrelated')
  const restarted = await prepareBackups(folder, remote)
  await restarted.run(db)
  expect(signal).toHaveBeenCalledTimes(1)
  vi.setSystemTime(Date.now() + 8 * 86400000)
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  await restarted.run(db)
  expect(report).toHaveBeenCalledWith('Backup recovery point exceeds 24 hours.')
  expect(signal).toHaveBeenCalledTimes(2)
  expect(await readdir(backupDir)).not.toContain(manual)
  expect(await readFile(join(backupDir, 'other.sqlite'), 'utf8')).toBe('unrelated')
})

test('remote mismatch fails closed before a migration and cannot signal daily success', async () => {
  const { signal, remote } = remoteFixture()
  const failed = { ...remote, get: async () => new Uint8Array() }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { run } = await prepareBackups(folder, failed)
  await run(db)
  expect(signal).toHaveBeenCalledWith(false)
  expect(await readdir(backupDir)).toEqual([])
  db.exec('PRAGMA user_version=0')
  await expect(prepareBackups(folder, failed)).rejects.toThrow(/Pre-migration/)
  expect(signal).toHaveBeenCalledTimes(1)
  expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(0)
})

test('partial bucket settings cannot silently downgrade to local-only', async () => {
  await expect(bucket({ BACKUP_BUCKET: 'missing-host' })).rejects.toThrow(/Incomplete/)
})

test('single writer issues the last permitted ID and rejects overflow without committing', async () => {
  vi.stubEnv('ORDER_ID_CEILING', '1000000000')
  const service = await prepareBackups(folder, remoteFixture().remote)
  await service.start(db)()
  const w = workspace(db, 1, Date.now())
  db.exec("INSERT INTO sqlite_sequence(name,seq) VALUES('orders',999999998)")
  const insert = (key: string) =>
    transaction(db, () => create(db, w, key, { product: 'Tube', quantity: 2, due: '2027-01-01' }))
  const saved = insert('penultimate').order
  const before = workspace(db, 1, Date.now())
  expect(() => transaction(db, () => reset(db, before, before.revision, Date.now()))).toThrow(
    /range exhausted/,
  )
  expect(list(db, before)).toEqual([saved])
  expect(workspace(db, 1, Date.now())).toEqual(before)
  expect(insert('last').order.id).toBe(1_000_000_000)
  expect(() => insert('beyond')).toThrow(/range exhausted/)
  expect(() => db.exec('UPDATE workspaces SET generation=1000000001 WHERE id=2')).toThrow(
    /range exhausted/,
  )
  expect(list(db, w)).toHaveLength(2)
  expect(workspace(db, 1, Date.now()).revision).toBe(2)
  expect(() => service.start(db)).toThrow(/outside configured/)
})

test('optional allocation policy rejects ambiguous values without constraining local stores', async () => {
  const service = await prepareBackups(folder, remoteFixture().remote)
  for (const value of ['1e9', '0', '1000000000 ', '01000000000', '999999999', '9007200000000000']) {
    vi.stubEnv('ORDER_ID_CEILING', value)
    expect(() => service.start(db)).toThrow(/ORDER_ID_CEILING/)
  }
  vi.stubEnv('ORDER_ID_CEILING', undefined)
  await service.start(db)()
  db.exec("INSERT INTO sqlite_sequence(name,seq) VALUES('orders',1000000000)")
  const w = workspace(db, 1, Date.now())
  expect(
    transaction(db, () => create(db, w, 'local', { product: 'A', quantity: 1, due: '2027-01-01' }))
      .order.id,
  ).toBe(1_000_000_001)
})

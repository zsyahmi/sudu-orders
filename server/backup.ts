import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { schemaVersion, transaction } from './database.ts'

const day = 86_400_000
export const rangeSize = 1_000_000_000

// Keep this setting outside the volume. Each disaster recovery retires a whole range.
export function allocationCeiling() {
  const value = process.env.ORDER_ID_CEILING
  if (value === undefined) return
  const limit = Number(value)
  if (
    !/^[1-9][0-9]*$/.test(value) ||
    !Number.isSafeInteger(limit) ||
    limit < rangeSize ||
    limit % rangeSize !== 0
  )
    throw Error('ORDER_ID_CEILING must be a positive safe multiple of 1000000000.')
  return limit
}

function sequence(db: DatabaseSync) {
  return Number(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='orders'").get()?.seq ?? 0)
}

// Installed on the only application writer before listen. TEMP keeps the schema portable.
function enforceRange(db: DatabaseSync) {
  const upper = allocationCeiling()
  if (!upper) return
  const lower = upper - rangeSize
  const current = sequence(db)
  if (
    current < lower ||
    current >= upper ||
    db
      .prepare('SELECT 1 FROM workspaces WHERE generation <= ? OR generation >= ?')
      .get(lower, upper)
  )
    throw Error('Database outside configured allocation range. Verify ORDER_ID_CEILING.')
  db.exec(`
    CREATE TEMP TRIGGER order_id_limit AFTER INSERT ON main.orders
    WHEN NEW.id > ${upper}
    BEGIN SELECT RAISE(ABORT,'Order allocation range exhausted'); END;
    CREATE TEMP TRIGGER generation_limit AFTER UPDATE OF generation ON main.workspaces
    WHEN NEW.generation > ${upper}
    BEGIN SELECT RAISE(ABORT,'Workspace allocation range exhausted'); END;
  `)
}

const filename = /^(daily|manual|migration)-(\d{13})-([a-f0-9-]{36})-([0-9a-f]{64})\.sqlite$/
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export type Destination = {
  put: (key: string, bytes: Uint8Array) => Promise<void>
  get: (key: string) => Promise<Uint8Array>
  name: string
  signal?: (success: boolean) => Promise<void>
}

export async function bucket(env = process.env): Promise<Destination | undefined> {
  const {
    BACKUP_ENDPOINT: endpoint,
    BACKUP_BUCKET: Bucket,
    BACKUP_ACCESS_KEY_ID: accessKeyId,
    BACKUP_SECRET_ACCESS_KEY: secretAccessKey,
    BACKUP_HEARTBEAT_URL: url,
  } = env
  if (
    !endpoint &&
    !Bucket &&
    !accessKeyId &&
    !secretAccessKey &&
    !url &&
    !env.BACKUP_REGION &&
    !env.BACKUP_PATH_STYLE
  )
    return
  if (
    !endpoint?.startsWith('https://') ||
    !Bucket ||
    !accessKeyId ||
    !secretAccessKey ||
    (url && !url.startsWith('https://'))
  )
    throw Error('Incomplete or insecure backup configuration.')
  const { S3Client, GetObjectCommand, PutObjectCommand } = await import('@aws-sdk/client-s3')
  const client = new S3Client({
    endpoint,
    region: env.BACKUP_REGION || 'auto',
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 3,
    forcePathStyle: env.BACKUP_PATH_STYLE === 'true',
  })
  return {
    name: endpoint + '/' + Bucket,
    async put(key, bytes) {
      await client.send(new PutObjectCommand({ Bucket, Key: 'sudu/' + key, Body: bytes }), {
        abortSignal: AbortSignal.timeout(60_000),
      })
    },
    async get(key) {
      const response = await client.send(new GetObjectCommand({ Bucket, Key: 'sudu/' + key }), {
        abortSignal: AbortSignal.timeout(60_000),
      })
      if (!response.Body) throw Error('Missing backup body')
      return response.Body.transformToByteArray()
    },
    signal: url
      ? async (success) => {
          const response = await fetch(success ? url : url + '/fail', {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
          })
          if (!response.ok) throw Error('Backup monitor unavailable')
        }
      : undefined,
  }
}

function validate(db: DatabaseSync) {
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('Snapshot failed integrity checks')
}

export async function snapshot(
  db: DatabaseSync,
  directory: string,
  kind: 'daily' | 'manual' | 'migration',
  remote?: Destination,
) {
  const pending = join(directory, '.pending-' + randomUUID())
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const started = Date.now()
  try {
    await backup(db, pending)
    const check = new DatabaseSync(pending, { readOnly: true })
    try {
      validate(check)
    } finally {
      check.close()
    }
    const bytes = await readFile(pending)
    const hash = digest(bytes)
    const name = kind + '-' + started + '-' + randomUUID() + '-' + hash + '.sqlite'
    if (remote) {
      await remote.put(name, bytes)
      if (digest(await remote.get(name)) !== hash) throw Error('Remote snapshot mismatch')
    }
    await rename(pending, join(directory, name))
    return name
  } finally {
    await rm(pending, { force: true })
    await rm(pending + '-wal', { force: true })
    await rm(pending + '-shm', { force: true })
  }
}

// The record is local to this service. Changing destinations forces fresh verification.
export async function prepareBackups(data: string, destination?: Destination) {
  const remote = destination ?? (await bucket())
  const directory = join(data, 'backups')
  const path = join(data, 'orders.sqlite')
  if (existsSync(join(data, 'restore.pending')))
    throw Error('Incomplete restore. Use a verified directory.')
  if (existsSync(path)) {
    const existing = new DatabaseSync(path, { readOnly: true })
    try {
      const version = Number(existing.prepare('PRAGMA user_version').get()?.user_version)
      if (
        version < schemaVersion &&
        existing.prepare("SELECT name FROM sqlite_schema WHERE type='table'").get()
      ) {
        try {
          await snapshot(existing, directory, 'migration', remote)
        } catch {
          throw Error(
            'Pre-migration backup failed. Verify database integrity, storage and backup settings.',
          )
        }
      }
    } finally {
      existing.close()
    }
  }
  const marker = join(directory, 'verified.json')
  const target = digest(Buffer.from(remote?.name ?? 'local'))
  async function run(db: DatabaseSync) {
    let last = 0
    try {
      const record = JSON.parse(await readFile(marker, 'utf8'))
      const found = filename.exec(record.name)
      if (
        record.target === target &&
        found?.[1] === 'daily' &&
        existsSync(join(directory, record.name))
      )
        last = Number(found[2])
    } catch {
      /* A missing or unreadable marker forces a new snapshot. */
    }
    const age = Date.now() - last
    if (age >= 0 && age < day - 300_000) return
    if (last && age > day) console.error('Backup recovery point exceeds 24 hours.')
    try {
      const name = await snapshot(db, directory, 'daily', remote)
      for (const file of await readdir(directory)) {
        const stamp = filename.exec(file)?.[2]
        if (stamp && Date.now() - Number(stamp) > 7 * day) await rm(join(directory, file))
      }
      await writeFile(marker, JSON.stringify({ name, target }), { mode: 0o600 })
    } catch {
      console.error('Daily snapshot failed. Retrying within five minutes.')
      await remote?.signal?.(false)
      return
    }
    await remote?.signal?.(true)
  }
  function start(db: DatabaseSync) {
    enforceRange(db)
    let pending: Promise<void> | undefined
    function tick() {
      pending ??= run(db)
        .catch(() => console.error('Backup alert delivery failed.'))
        .finally(() => {
          pending = undefined
        })
    }
    tick()
    const timer = setInterval(tick, 300_000)
    timer.unref()
    return async () => {
      clearInterval(timer)
      await pending
    }
  }
  return { start, run }
}

export async function restore(
  source: string,
  target: string,
  lastIssued?: number,
  remote?: Destination,
) {
  const name = basename(source)
  const expected = filename.exec(name)?.[4]
  const ceiling = allocationCeiling()
  const highWater = ceiling ?? lastIssued
  if (
    !expected ||
    highWater === undefined ||
    !Number.isSafeInteger(highWater) ||
    highWater < 0 ||
    highWater >= Number.MAX_SAFE_INTEGER ||
    (ceiling && (lastIssued !== undefined || !Number.isSafeInteger(ceiling + rangeSize)))
  )
    throw Error('Supply a verified snapshot with room for the next allocation range')
  const bytes = remote ? await remote.get(name) : await readFile(source)
  if (digest(bytes) !== expected) throw Error('Snapshot checksum mismatch')
  // Exclusive creation protects the running database and any previous restore attempt.
  await mkdir(target, { mode: 0o700 })
  const pending = join(target, 'restore.pending')
  await writeFile(pending, bytes, { mode: 0o600, flag: 'wx' })
  const db = new DatabaseSync(pending)
  try {
    validate(db)
    if (db.prepare('PRAGMA user_version').get()?.user_version !== schemaVersion)
      throw Error('Use the original database version for this restore')
    if (
      highWater < sequence(db) ||
      (ceiling && db.prepare('SELECT 1 FROM workspaces WHERE generation > ?').get(ceiling))
    )
      throw Error('Order ID high-water mark precedes the saved allocation')
    transaction(db, () => {
      db.exec('PRAGMA defer_foreign_keys=ON; DELETE FROM sessions')
      db.prepare('UPDATE workspaces SET generation=max(generation+1,?),revision=revision+1').run(
        ceiling ? ceiling + 1 : Date.now(),
      )
      db.exec(
        'UPDATE orders SET generation=(SELECT generation FROM workspaces WHERE id=orders.workspace_id)',
      )
      db.prepare("DELETE FROM sqlite_sequence WHERE name='orders'").run()
      db.prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('orders',?)").run(highWater)
    })
    validate(db)
  } finally {
    db.close()
  }
  await rename(pending, join(target, 'orders.sqlite'))
}

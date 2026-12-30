import { argon2, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { transaction } from './database.ts'
import { seed } from './orders.ts'
import { Problem } from './problem.ts'

export type Demo = { name: string; username: string; password: string }
export type Identity = {
  accountId: number
  name: string
  idleExpiresAt: number
  absoluteExpiresAt: number
}

const idle = 30 * 60_000
const lifetime = 8 * 60 * 60_000
const prefix = '$argon2id$v=19$m=19456,t=2,p=1$'

function digest(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory: 19456,
        passes: 2,
        parallelism: 1,
        tagLength: 32,
      },
      (error, hash) => (error ? reject(error) : resolve(hash)),
    )
  })
}

function encode(bytes: Buffer) {
  return bytes.toString('base64').replace(/=+$/, '')
}

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return prefix + encode(salt) + '$' + encode(await digest(password, salt))
}

async function matches(password: string, stored?: string) {
  const [salt, hash] = stored?.startsWith(prefix) ? stored.slice(prefix.length).split('$') : []
  const nonce = Buffer.from(salt ?? '', 'base64')
  const expected = Buffer.from(hash ?? '', 'base64')
  // Unknown usernames perform the same expensive derivation as known usernames.
  const actual = await digest(password, nonce.length === 16 ? nonce : randomBytes(16))
  return (
    nonce.length === 16 && expected.length === actual.length && timingSafeEqual(actual, expected)
  )
}

function account(db: DatabaseSync, username: string) {
  return db.prepare('SELECT id, password_hash FROM accounts WHERE username = ?').get(username) as
    { id: number; password_hash: string } | undefined
}

export async function initializeDemo(
  db: DatabaseSync,
  secret: string,
  now: number,
): Promise<Demo[]> {
  if (!secret) throw new Error('Demo initialization requires a stable secret')
  const demos = [
    { name: 'Production backlog', username: 'manager-b' },
    { name: 'Routine production', username: 'manager-a' },
  ].map(({ name, username }) => ({
    name,
    username,
    password: createHmac('sha256', secret)
      .update('demo-password:' + username)
      .digest('base64url')
      .slice(0, 20),
  }))

  // Keep expensive password work outside the writer transaction. Never overwrite a
  // pre-existing account or silently reseed a workspace on restart.
  const passwords = await Promise.all(
    demos.map(async ({ username, password }) => {
      const existing = account(db, username)
      if (!existing) return hashPassword(password)
      if (!(await matches(password, existing.password_hash))) {
        throw new Error('Demo credentials mismatch. Check the configured secret for this database.')
      }
      return existing.password_hash
    }),
  )

  transaction(db, () => {
    for (const [i, { username, name }] of demos.entries()) {
      const existing = account(db, username)
      if (existing) {
        if (existing.password_hash !== passwords[i])
          throw new Error('Concurrent demo initialization. Retry startup.')
        continue
      }
      const { lastInsertRowid: user } = db
        .prepare('INSERT INTO accounts (username, password_hash, name) VALUES (?, ?, ?)')
        .run(username, passwords[i]!, name)
      const { lastInsertRowid: workspace } = db
        .prepare('INSERT INTO workspaces (account_id) VALUES (?)')
        .run(user)
      seed(db, Number(workspace), now)
    }
  })
  return demos
}

export async function authenticate(db: DatabaseSync, username: string, password: string) {
  const user = account(db, username)
  if (!(await matches(password, user?.password_hash)) || !user) {
    throw new Problem(401, 'invalid_login', 'Incorrect username or password.')
  }
  return user.id
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function login(db: DatabaseSync, accountId: number, oldToken: string, now: number) {
  const token = randomBytes(32).toString('base64url')
  db.prepare(
    'DELETE FROM sessions WHERE token_hash = ? OR last_active <= ? OR created_at <= ?',
  ).run(tokenHash(oldToken), now - idle, now - lifetime)
  db.prepare(
    'INSERT INTO sessions(token_hash, account_id, created_at, last_active) VALUES (?, ?, ?, ?)',
  ).run(tokenHash(token), accountId, now, now)
  return token
}

export function session(
  db: DatabaseSync,
  token: string,
  now: number,
  touch: boolean,
): Identity | null {
  if (!token) return null
  const hash = tokenHash(token)
  const row = db
    .prepare(
      `
    SELECT account_id, name, created_at, last_active
    FROM sessions JOIN accounts ON accounts.id = sessions.account_id
    WHERE token_hash = ? AND last_active > ? AND created_at > ?
  `,
    )
    .get(hash, now - idle, now - lifetime) as
    | {
        account_id: number
        name: string
        created_at: number
        last_active: number
      }
    | undefined
  if (!row) return null
  const lastActive = touch ? Math.max(now, row.last_active) : row.last_active
  if (lastActive > row.last_active) {
    db.prepare('UPDATE sessions SET last_active = ? WHERE token_hash = ?').run(lastActive, hash)
  }
  return {
    accountId: row.account_id,
    name: row.name,
    idleExpiresAt: lastActive + idle,
    absoluteExpiresAt: row.created_at + lifetime,
  }
}

export function logout(db: DatabaseSync, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token))
}

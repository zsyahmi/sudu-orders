// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { openDatabase } from './database.ts'
import { authenticate, initializeDemo, login, logout, session } from './sessions.ts'

const start = Date.UTC(2026, 11, 30)
const minute = 60_000
let db: ReturnType<typeof openDatabase>
beforeEach(() => {
  db = openDatabase(':memory:')
})
afterEach(() => db.close())

test('bootstrap authenticates both demos and never reseeds existing work on restart', async () => {
  const secret = randomUUID()
  const demos = await initializeDemo(db, secret, start)
  expect(demos).toHaveLength(2)
  for (const demo of demos) {
    const user = await authenticate(db, demo.username, demo.password)
    const row = db.prepare('SELECT name,password_hash FROM accounts WHERE id=?').get(user)
    expect(row?.name).toBe(demo.name)
    expect(row?.password_hash).toMatch(/^\$argon2id\$/)
    expect(row?.password_hash).not.toContain(demo.password)
  }

  const orders = db.prepare('SELECT * FROM orders ORDER BY id')
  db.exec("UPDATE orders SET status='Completed' WHERE product='Steel bracket'")
  const before = orders.all()
  expect(before).toHaveLength(28)
  expect(await initializeDemo(db, secret, start + 86400000)).toEqual(demos)
  expect(orders.all()).toEqual(before)
  await expect(initializeDemo(db, randomUUID(), start)).rejects.toThrow(/secret/)
  expect(orders.all()).toEqual(before)
})

test('unknown usernames and incorrect passwords yield the same public error', async () => {
  const demos = await initializeDemo(db, randomUUID(), start)
  const invalid = { code: 'invalid_login', status: 401, message: 'Incorrect username or password.' }
  await expect(authenticate(db, demos[0]!.username, demos[1]!.password)).rejects.toMatchObject(
    invalid,
  )
  await expect(authenticate(db, 'unknown', demos[0]!.password)).rejects.toMatchObject(invalid)
})

function signedIn() {
  db.exec(
    "INSERT INTO accounts (username, password_hash, name) VALUES ('one','unused','One'), ('two','unused','Two')",
  )
  return login(db, 1, '', start)
}

test('switching accounts rotates a hashed session and logout leaves other devices signed in', () => {
  const original = signedIn()
  const other = login(db, 1, '', start)
  expect(
    db.prepare('SELECT token_hash FROM sessions WHERE token_hash=?').get(original),
  ).toBeUndefined()
  const next = login(db, 2, original, start + 1)
  expect(session(db, original, start + 1, true)).toBeNull()
  expect(session(db, next, start + 1, false)).toMatchObject({ accountId: 2, name: 'Two' })
  logout(db, next)
  expect(session(db, next, start + 2, false)).toBeNull()
  expect(session(db, other, start + 2, false)?.accountId).toBe(1)
})

test('polls cannot prolong a session and late activity cannot revive it', () => {
  const token = signedIn()
  const deadline = start + 30 * minute
  expect(session(db, token, deadline - 1, false)?.idleExpiresAt).toBe(deadline)
  expect(session(db, token, deadline, true)).toBeNull()
  expect(session(db, token, deadline + 1, false)).toBeNull()
})

test('deliberate activity extends only the idle deadline', () => {
  const token = signedIn()
  const deadline = start + 480 * minute
  for (let t = start + 20 * minute; t < deadline; t += 20 * minute) {
    expect(session(db, token, t, true)).toMatchObject({
      idleExpiresAt: t + 30 * minute,
      absoluteExpiresAt: deadline,
    })
  }
  expect(session(db, token, deadline, true)).toBeNull()
})

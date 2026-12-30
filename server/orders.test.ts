// @vitest-environment node
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Problem } from './problem.ts'
import { openDatabase, transaction } from './database.ts'
import { create, list, lookup, reset, seed, update, workspace } from './orders.ts'
import type { DatabaseSync } from 'node:sqlite'
import type { Workspace } from './types.ts'

const now = Date.parse('2026-12-31T16:00:00Z')
const draft = { product: 'Motor casing', quantity: 5000, due: '2026-12-15' }
let db: DatabaseSync
let w: Workspace
let other: Workspace
beforeEach(() => {
  db = openDatabase(':memory:')
  db.exec(`
    INSERT INTO accounts VALUES (1, 'a', 'fixture', 'Routine production'),
      (2, 'b', 'fixture', 'Production backlog');
    INSERT INTO workspaces(id, account_id) VALUES(12, 1), (23, 2)
  `)
  w = workspace(db, 2, now)
  other = workspace(db, 1, now)
})
afterEach(() => db.close())

test('seed uses workspace midnight and keeps the two production scenarios distinct', () => {
  expect(workspace(db, 2, now - 1).businessDate).toBe('2026-12-31')
  expect(w.businessDate).toBe('2027-01-01')
  transaction(db, () => {
    seed(db, w.id, now)
    seed(db, other.id, now)
  })
  expect(list(db, w)).toHaveLength(14)
  expect(list(db, w).find((o) => o.product === 'Steel bracket')?.due).toBe('2027-01-01')
  expect(list(db, other).find((o) => o.product === 'Steel bracket')?.due).toBe('2027-01-06')
})

test.each([500, 800])('first submission wins when the winning quantity is %i', (quantity) => {
  const winner = { ...draft, quantity }
  const loser = { ...draft, quantity: quantity === 500 ? 800 : 500 }
  const first = transaction(db, () => create(db, w, 'shared', winner))
  expect(() => transaction(db, () => create(db, w, 'shared', loser))).toThrow(
    expect.objectContaining({ status: 409, order: first.order }),
  )
  expect(lookup(db, w, 'shared')).toEqual(first.order)
  expect(lookup(db, other, 'shared')).toBeNull()
  const repeat = transaction(db, () => create(db, w, 'repeat', winner))
  expect(repeat.order.id).toBeGreaterThan(first.order.id)
  expect(workspace(db, 2, now).revision).toBe(2)
})

test('same-key replay after an edit returns the current order without advancing revision', () => {
  const first = transaction(db, () => create(db, w, 'key', draft))
  const change = { status: 'Completed', mutationId: 'done', version: 1 } as const
  const { order } = transaction(db, () => update(db, w, first.order.id, change))
  expect(order).toMatchObject({ status: 'Completed', version: 2, lastMutationId: 'done' })
  expect(transaction(db, () => update(db, w, order.id, change))).toEqual({ order, replayed: true })
  expect(
    transaction(db, () => create(db, w, 'key', { ...draft, product: ' Motor casing ' })),
  ).toEqual({ order, replayed: true })
  expect(() =>
    transaction(db, () => update(db, w, order.id, { ...change, status: 'Pending' })),
  ).toThrow(expect.objectContaining({ status: 409 }))
  expect(() => transaction(db, () => update(db, other, order.id, change))).toThrow(
    expect.objectContaining({ status: 404 }),
  )
  expect(workspace(db, 2, now).revision).toBe(2)
})

test('Undo acts independently and cannot overwrite an intervening change', () => {
  const first = transaction(db, () => create(db, w, 'a', draft)).order
  const second = transaction(db, () => create(db, w, 'b', draft)).order
  const change = { status: 'In progress', version: 1, mutationId: 'start' } as const
  transaction(db, () => update(db, w, first.id, change))
  transaction(db, () => update(db, w, second.id, { ...change, mutationId: 'second' }))
  const undo = { status: 'Pending', version: 2, mutationId: 'undo' } as const
  transaction(db, () => update(db, w, first.id, undo))
  expect(lookup(db, w, 'b')?.status).toBe('In progress')
  transaction(db, () => update(db, w, first.id, { ...change, version: 3, mutationId: 'again' }))
  expect(() => transaction(db, () => update(db, w, first.id, undo))).toThrow(
    expect.objectContaining({ status: 409, order: expect.objectContaining({ version: 4 }) }),
  )
  expect(workspace(db, 2, now).revision).toBe(6)
})

test('stale reset cannot lose another change, and confirmed reset retires IDs and creation keys', () => {
  const { order } = transaction(db, () => create(db, w, 'key', draft))
  const foreign = transaction(db, () => create(db, other, 'key', draft))
  const latest = workspace(db, 2, now)
  expect(() => transaction(db, () => reset(db, latest, w.revision, now))).toThrow(/confirm again/)
  expect(lookup(db, w, 'key')).toEqual(order)
  transaction(db, () => reset(db, latest, latest.revision, now))
  const fresh = workspace(db, 2, now)
  expect(fresh).toMatchObject({ generation: 2, revision: 2 })
  expect(lookup(db, fresh, 'key')).toBeNull()
  expect(list(db, fresh)).toHaveLength(14)
  expect(list(db, fresh).every((row) => row.id > foreign.order.id)).toBe(true)
  expect(lookup(db, other, 'key')).toEqual(foreign.order)
})

test('failed reseed rolls back deletion, generation, revision and replay data', () => {
  const { order } = transaction(db, () => create(db, w, 'key', draft))
  const latest = workspace(db, 2, now)
  db.exec(`CREATE TEMP TRIGGER interrupt_seed BEFORE INSERT ON orders
    WHEN NEW.product = 'Steel bracket' BEGIN SELECT RAISE(ABORT, 'seed interrupted'); END`)
  expect(() => transaction(db, () => reset(db, latest, latest.revision, now))).toThrow(
    /seed interrupted/,
  )
  expect(list(db, w)).toEqual([order])
  expect(workspace(db, 2, now)).toEqual(latest)
  expect(lookup(db, w, 'key')).toEqual(order)
})

test('failed revision increment rolls back a creation', () => {
  db.exec(`CREATE TEMP TRIGGER interrupt_revision BEFORE UPDATE ON workspaces
    BEGIN SELECT RAISE(ABORT, 'revision interrupted'); END`)
  expect(() => transaction(db, () => create(db, w, 'key', draft))).toThrow(/revision interrupted/)
  expect(lookup(db, w, 'key')).toBeNull()
  expect(workspace(db, 2, now)).toEqual(w)
})

test.each([{ quantity: 0 }, { quantity: 1.5 }, { product: ' ' }, { due: '2026-02-29' }])(
  'SQLite rejects %j',
  (invalid) => {
    expect(() => transaction(db, () => create(db, w, 'bad', { ...draft, ...invalid }))).toThrow(
      /CHECK constraint failed|cannot store REAL/,
    )
    expect(list(db, w)).toEqual([])
  },
)

// Model two operators observing, changing and retrying one order at different points.
// Reproduce a failure with Vitest's -t "operator sequence 42$" and the same seed.
const runs = process.env.SUDU_RELEASE === '1' ? 1000 : 100
test.each(Array.from({ length: runs }, (_, i) => i + 1))('operator sequence %i', (seedNumber) => {
  let state = seedNumber
  const pick = (length: number) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * length)
  }
  const order = transaction(db, () => create(db, w, 'key', draft)).order
  const model = { ...order }
  const versions = [1, 1]
  for (let step = 0; step < 16; step++) {
    const actor = pick(2)
    const version = versions[actor]!
    const action = pick(5)

    let expected = 'refreshed'
    let actual = 'refreshed'
    try {
      if (action === 0) {
        versions[actor] = lookup(db, w, 'key')!.version
      } else if (action === 1) {
        expected = 'replayed'
        actual = transaction(db, () => create(db, w, 'key', draft)).replayed
          ? 'replayed'
          : 'created'
      } else {
        const status = (['Pending', 'In progress', 'Completed'] as const)[action - 2]!
        const mutationId = 'operator-change-' + step
        if (version !== model.version) expected = 'version_conflict'
        else if (status === model.status) expected = 'unchanged_status'
        else {
          expected = 'updated'
          model.status = status
          model.lastMutationId = mutationId
          versions[actor] = ++model.version
        }
        const result = transaction(db, () =>
          update(db, w, order.id, { status, version, mutationId }),
        )
        actual = result.replayed ? 'replayed' : 'updated'
      }
    } catch (error) {
      if (!(error instanceof Problem)) throw error
      actual = error.code
    }
    expect({ step, actor, actual }).toEqual({ step, actor, actual: expected })
    expect(list(db, w)).toEqual([model])
    expect(workspace(db, 2, now)).toEqual({ ...w, revision: model.version })
    expect(list(db, other)).toEqual([])
  }
})

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Problem } from './problem.ts'
import type { Workspace, Order, Draft, Change } from './types.ts'

function businessDate(timeZone: string, now: number) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now)
}

export function workspace(db: DatabaseSync, accountId: number, now: number): Workspace {
  const row = db
    .prepare('SELECT id, generation, revision, timezone FROM workspaces WHERE account_id = ?')
    .get(accountId) as Omit<Workspace, 'businessDate'> | undefined
  if (!row) throw new Problem(404, 'workspace_not_found', 'Workspace unavailable.')
  return { ...row, businessDate: businessDate(row.timezone, now) }
}

// Insert in entry order to preserve the relative ID ordering of the assessment fixtures.
const samples: [string, number, number, Order['status']][] = [
  ['Pump cover', 310, 0, 'Completed'],
  ['Bearing block', 550, -2, 'Completed'],
  ['Spacer ring', 1400, 1, 'Completed'],
  ['Support arm', 75, 4, 'In progress'],
  ['Shaft collar', 350, 8, 'Pending'],
  ['Piston sleeve', 640, 6, 'Pending'],
  ['Mounting plate', 2400, 5, 'Pending'],
  ['Gear assembly', 900, 3, 'In progress'],
  ['Flange coupling', 360, 1, 'Pending'],
  ['Steel bracket', 50, 0, 'In progress'],
  ['Motor casing', 5000, 2, 'Pending'],
  ['Drive shaft', 120, -1, 'In progress'],
  ['Bearing cap', 600, -2, 'Pending'],
  ['Valve housing', 200, -3, 'In progress'],
]

export function seed(db: DatabaseSync, workspaceId: number, now: number) {
  const row = db
    .prepare(
      `SELECT generation, timezone, name FROM workspaces
    JOIN accounts ON account_id = accounts.id WHERE workspaces.id = ?`,
    )
    .get(workspaceId)
  if (!row) throw new Problem(404, 'workspace_not_found', 'Workspace unavailable.')
  const day = businessDate(String(row.timezone), now)
  const insert = db.prepare(`INSERT INTO orders
    (workspace_id, generation, creation_key, product, quantity, due, status)
    VALUES (?, ?, ?, ?, ?, date(?, ?), ?)`)
  for (const [product, quantity, offset, status] of samples) {
    const days =
      row.name === 'Routine production' && product !== 'Valve housing' ? offset + 5 : offset
    insert.run(
      workspaceId,
      row.generation!,
      randomUUID(),
      product,
      quantity,
      day,
      days + ' days',
      status,
    )
  }
}

const columns = 'id, product, quantity, due, status, version, last_mutation_id AS lastMutationId'
const select = `SELECT ${columns} FROM orders WHERE workspace_id = ? AND generation = ?`

export function list(db: DatabaseSync, w: Workspace): Order[] {
  return db.prepare(select + ' ORDER BY id DESC').all(w.id, w.generation) as unknown as Order[]
}

export function lookup(db: DatabaseSync, w: Workspace, key: string): Order | null {
  const row = db.prepare(select + ' AND creation_key = ?').get(w.id, w.generation, key)
  return (row as Order | undefined) ?? null
}

function advance(db: DatabaseSync, w: Workspace) {
  const result = db
    .prepare('UPDATE workspaces SET revision = revision + 1 WHERE id = ? AND generation = ?')
    .run(w.id, w.generation)
  if (!result.changes) throw new Problem(409, 'generation_conflict', 'Reload the reset workspace.')
}

export function create(db: DatabaseSync, w: Workspace, key: string, draft: Draft) {
  const { quantity, due } = draft
  const product = draft.product.trim()
  const existing = lookup(db, w, key)
  if (existing) {
    // Status and version can change after a lost response. Only creation fields define the intent.
    if (existing.product !== product || existing.quantity !== quantity || existing.due !== due) {
      throw new Problem(
        409,
        'creation_conflict',
        'This submission already saved different details.',
        existing,
      )
    }
    return { order: existing, replayed: true }
  }
  const order = db
    .prepare(
      `INSERT INTO orders
    (workspace_id, generation, creation_key, product, quantity, due)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING ${columns}`,
    )
    .get(w.id, w.generation, key, product, quantity, due) as Order
  advance(db, w)
  return { order, replayed: false }
}

export function update(db: DatabaseSync, w: Workspace, id: number, change: Change) {
  const current = db.prepare(select + ' AND id = ?').get(w.id, w.generation, id) as
    Order | undefined
  if (!current) throw new Problem(404, 'order_not_found', 'Order unavailable.')
  if (change.mutationId === current.lastMutationId) {
    if (current.version === change.version + 1 && current.status === change.status)
      return { order: current, replayed: true }
    throw new Problem(409, 'mutation_conflict', 'This change identifier was already used.', current)
  }
  if (current.version !== change.version)
    throw new Problem(
      409,
      'version_conflict',
      'Review the latest order before changing it.',
      current,
    )
  if (current.status === change.status)
    throw new Problem(422, 'unchanged_status', 'Choose a different status.')
  const order = db
    .prepare(
      `UPDATE orders
    SET status = ?, version = version + 1, last_mutation_id = ?
    WHERE workspace_id = ? AND generation = ? AND id = ? AND version = ?
    RETURNING ${columns}`,
    )
    .get(change.status, change.mutationId, w.id, w.generation, id, change.version) as Order
  advance(db, w)
  return { order, replayed: false }
}

export function reset(db: DatabaseSync, w: Workspace, revision: number, now: number) {
  if (w.revision !== revision)
    throw new Problem(409, 'revision_conflict', 'The workspace changed. Review and confirm again.')
  db.prepare('DELETE FROM orders WHERE workspace_id = ? AND generation = ?').run(w.id, w.generation)
  const result = db
    .prepare(
      `UPDATE workspaces SET generation = generation + 1, revision = revision + 1
    WHERE id = ? AND generation = ? AND revision = ?`,
    )
    .run(w.id, w.generation, revision)
  if (!result.changes)
    throw new Problem(409, 'revision_conflict', 'The workspace changed. Review and confirm again.')
  seed(db, w.id, now)
}

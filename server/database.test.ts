// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { openDatabase, transaction } from './database.ts'

let folder: string
let path: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sudu-db-'))
  path = join(folder, 'orders.db')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const account = "INSERT INTO accounts VALUES (1, 'test', 'fixture', 'Manager')"

test('fresh and reopened connections enforce durable writes and reject newer schemas', () => {
  const first = openDatabase(path)
  try {
    first.exec(account)
  } finally {
    first.close()
  }
  const db = openDatabase(path)
  try {
    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal')
    expect(db.prepare('PRAGMA synchronous').get()?.synchronous).toBe(2)
    expect(db.prepare('SELECT name FROM accounts').get()?.name).toBe('Manager')
    expect(() => db.exec('INSERT INTO workspaces(account_id) VALUES (2)')).toThrow(/FOREIGN KEY/)
    db.exec('PRAGMA user_version = 999')
  } finally {
    db.close()
  }
  expect(() => openDatabase(path)).toThrow(/Unsupported database version/)
})

test('the second connection reads committed state and fails fast on a competing write', () => {
  const first = openDatabase(path)
  const second = openDatabase(path)
  try {
    transaction(first, () => {
      first.exec(account)
      expect(second.prepare('SELECT name FROM accounts').get()).toBeUndefined()
      expect(() => transaction(second, () => second.exec(account))).toThrow(/locked/)
    })
    transaction(second, () => second.exec('INSERT INTO workspaces(account_id) VALUES (1)'))
    expect(first.prepare('SELECT account_id FROM workspaces').get()?.account_id).toBe(1)
  } finally {
    second.close()
    first.close()
  }
})

test('a process exit mid-transaction preserves earlier commits only', () => {
  const db = openDatabase(path)
  db.exec(account)
  db.close()
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { DatabaseSync } from 'node:sqlite'
    const connection = new DatabaseSync(process.argv[1])
    connection.exec('BEGIN IMMEDIATE; INSERT INTO workspaces(account_id) VALUES(1)')
    process.exit(97)
  `,
      path,
    ],
    { encoding: 'utf8', timeout: 5000 },
  )
  expect(child.status).toBe(97)
  const restored = openDatabase(path)
  try {
    expect(restored.prepare('SELECT name FROM accounts').get()?.name).toBe('Manager')
    expect(restored.prepare('SELECT * FROM workspaces').get()).toBeUndefined()
    expect(restored.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
  } finally {
    restored.close()
  }
})

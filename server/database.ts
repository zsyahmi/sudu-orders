import { DatabaseSync } from 'node:sqlite'

export const schemaVersion = 1
const initialSchema = `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    created_at INTEGER NOT NULL,
    last_active INTEGER NOT NULL CHECK (last_active >= created_at)
  ) STRICT;

  CREATE TABLE workspaces (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id),
    timezone TEXT NOT NULL DEFAULT 'Asia/Kuala_Lumpur',
    generation INTEGER NOT NULL DEFAULT 1 CHECK (generation BETWEEN 1 AND 9007199254740991),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),
    UNIQUE (id, generation)
  ) STRICT;

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL,
    generation INTEGER NOT NULL,
    creation_key TEXT NOT NULL CHECK (length(creation_key) > 0),
    product TEXT NOT NULL CHECK (length(trim(product)) BETWEEN 1 AND 80 AND instr(product, char(0)) = 0),
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9007199254740991),
    due TEXT NOT NULL CHECK (length(due) = 10 AND due BETWEEN '1000-01-01' AND '9999-12-31'
      AND date(due, '+0 days') IS due),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In progress', 'Completed')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
    last_mutation_id TEXT,
    FOREIGN KEY (workspace_id, generation) REFERENCES workspaces(id, generation),
    UNIQUE (workspace_id, generation, creation_key)
  ) STRICT;

  PRAGMA user_version = ${schemaVersion};
`

// Acquire the write lock before reading preconditions. Never await inside this callback.
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(path: string): DatabaseSync {
  // An async retry at the HTTP boundary can yield to other requests between attempts.
  const db = new DatabaseSync(path, { timeout: 0, enableForeignKeyConstraints: true })
  try {
    const journal = db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode
    if (journal !== 'wal' && path !== ':memory:') throw new Error('SQLite WAL unavailable')
    db.exec('PRAGMA synchronous = FULL')
    transaction(db, () => {
      const version = db.prepare('PRAGMA user_version').get()?.user_version
      if (version === 0) db.exec(initialSchema)
      else if (version !== schemaVersion) throw new Error('Unsupported database version')
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

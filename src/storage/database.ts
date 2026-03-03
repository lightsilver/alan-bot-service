/**
 * SQLite database initialization and schema migration.
 * Uses better-sqlite3 for synchronous access.
 */

import Database from 'better-sqlite3';
import path from 'node:path';

const SCHEMA_VERSION = 2;

const MIGRATIONS: Record<number, string[]> = {
  1: [
    `CREATE TABLE IF NOT EXISTS chat_history (
      id INTEGER PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      metadata TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_session ON chat_history(session_id, timestamp)`,
    `CREATE TABLE IF NOT EXISTS chat_history_archive (
      id INTEGER PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      metadata TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_archive_session ON chat_history_archive(session_id, timestamp)`,
    `CREATE TABLE IF NOT EXISTS wi_entries (
      id TEXT PRIMARY KEY,
      content TEXT NOT NULL,
      keys TEXT NOT NULL,
      config TEXT NOT NULL,
      embedding BLOB,
      embedding_status TEXT DEFAULT 'pending'
    )`,
    `CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)`,
    `INSERT INTO schema_version (version) VALUES (1)`,
  ],
  2: [
    `CREATE TABLE IF NOT EXISTS companion_facts (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.7,
      source TEXT,
      updated_at TEXT NOT NULL,
      expires_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_companion_facts_updated ON companion_facts(updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS companion_episodes (
      id INTEGER PRIMARY KEY,
      summary TEXT NOT NULL,
      salience REAL NOT NULL DEFAULT 0.5,
      tags TEXT,
      created_at TEXT NOT NULL,
      last_recalled_at TEXT,
      source TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_companion_episodes_created ON companion_episodes(created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS companion_affective_traces (
      id INTEGER PRIMARY KEY,
      emotion TEXT NOT NULL,
      valence REAL NOT NULL,
      intensity REAL NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      source TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_companion_affective_created ON companion_affective_traces(created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS companion_commitments (
      id INTEGER PRIMARY KEY,
      content TEXT NOT NULL,
      due_at TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      completed_at TEXT,
      source TEXT,
      last_reminded_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_companion_commitments_due ON companion_commitments(status, due_at)`,
  ],
};

export function initDatabase(workspacePath: string): Database.Database {
  const dbPath = path.join(workspacePath, 'internal', 'memory.sqlite');
  const db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  runMigrations(db);
  return db;
}

function runMigrations(db: Database.Database): void {
  const hasVersionTable = db
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'`)
    .get();

  if (!hasVersionTable) {
    db.transaction(() => {
      const bootstrap = MIGRATIONS[1] ?? [];
      for (const sql of bootstrap) {
        db.exec(sql);
      }
      if (SCHEMA_VERSION > 1) {
        for (let v = 2; v <= SCHEMA_VERSION; v++) {
          const stmts = MIGRATIONS[v] ?? [];
          for (const sql of stmts) {
            db.exec(sql);
          }
        }
        db.prepare('UPDATE schema_version SET version = ?').run(SCHEMA_VERSION);
      }
    })();
    return;
  }

  const row = db.prepare('SELECT version FROM schema_version').get() as
    | { version: number }
    | undefined;
  const currentVersion = row?.version ?? 0;

  if (currentVersion < SCHEMA_VERSION) {
    db.transaction(() => {
      for (let v = currentVersion + 1; v <= SCHEMA_VERSION; v++) {
        const stmts = MIGRATIONS[v];
        if (stmts) {
          for (const sql of stmts) {
            db.exec(sql);
          }
        }
      }
      db.prepare('UPDATE schema_version SET version = ?').run(SCHEMA_VERSION);
    })();
  }
}

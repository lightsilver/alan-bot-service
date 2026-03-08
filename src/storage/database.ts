/**
 * SQLite database initialization and schema migration.
 * Uses better-sqlite3 for synchronous access.
 */

import Database from 'better-sqlite3';
import path from 'node:path';

const SCHEMA_VERSION = 3;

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
  3: [
    `CREATE TABLE IF NOT EXISTS public_life_offers (
      offer_id TEXT PRIMARY KEY,
      character_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      offer_type TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      dispatch_intent TEXT NOT NULL,
      intent_summary TEXT NOT NULL,
      candidate_hubs_json TEXT NOT NULL,
      tone_profile TEXT NOT NULL,
      user_visible_pitch TEXT NOT NULL,
      shadow_ref TEXT,
      public_identity_handle TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_offers_scope_created ON public_life_offers(character_id, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_offers_scope_status_created ON public_life_offers(character_id, user_id, status, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS public_life_dispatch_instances (
      dispatch_instance_id TEXT PRIMARY KEY,
      character_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      source_offer_id TEXT NOT NULL,
      dispatch_type TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      dispatch_intent TEXT NOT NULL,
      intent_summary TEXT NOT NULL,
      candidate_hubs_json TEXT NOT NULL,
      selected_hub TEXT,
      public_shadow_id TEXT,
      outcome_level TEXT,
      primary_outcome_id TEXT,
      created_from TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_dispatch_scope_created ON public_life_dispatch_instances(character_id, user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_dispatch_scope_completed ON public_life_dispatch_instances(character_id, user_id, completed_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_dispatch_scope_status_completed ON public_life_dispatch_instances(character_id, user_id, status, completed_at DESC)`,
    `CREATE TABLE IF NOT EXISTS public_life_plaza_placements (
      placement_id TEXT PRIMARY KEY,
      dispatch_instance_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      plaza_id TEXT NOT NULL,
      visibility_state TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_placements_scope_plaza ON public_life_plaza_placements(character_id, user_id, plaza_id)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_placements_dispatch ON public_life_plaza_placements(dispatch_instance_id)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_placements_scope_id ON public_life_plaza_placements(character_id, user_id, placement_id)`,
    `CREATE TABLE IF NOT EXISTS public_life_retelling_hooks (
      hook_id TEXT PRIMARY KEY,
      dispatch_instance_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      source_type TEXT NOT NULL,
      event_anchor_summary TEXT NOT NULL,
      tellable_summary TEXT NOT NULL,
      retelling_pressure TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_hooks_scope_created ON public_life_retelling_hooks(character_id, user_id, created_at ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_public_life_hooks_scope_pending_created ON public_life_retelling_hooks(character_id, user_id, consumed, created_at ASC)`,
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

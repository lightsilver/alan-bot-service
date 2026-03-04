/**
 * PG StructuredMemoryStore adapter.
 *
 * Soulvai currently persists long-term memory in append-only `alan_memory`.
 * To preserve behavior parity with SQLite StructuredMemoryStore without
 * introducing new PG tables in this step, we rebuild a structured in-memory
 * store from alan_memory history on preload, then append new writes to PG.
 */

import Database from 'better-sqlite3';
import { StructuredMemoryStore } from '../../memory/store.js';
import type {
  AffectiveTraceMemory,
  CommitmentMemory,
  EpisodeMemory,
  FactMemory,
  MemoryExtractionProfile,
  PromptMemoryContextOptions,
  StructuredMemorySnapshot,
} from '../../memory/types.js';
import { query } from './pool.js';

interface StructuredMemoryPgStoreOptions {
  extractionProfile?: MemoryExtractionProfile;
  preloadLimit?: number;
}

export class StructuredMemoryPgStore {
  private readonly db: Database.Database;
  private readonly structured: StructuredMemoryStore;
  private readonly preloadLimit: number;

  constructor(
    private readonly workspaceKey: string,
    options?: StructuredMemoryPgStoreOptions,
  ) {
    this.db = new Database(':memory:');
    initStructuredSchema(this.db);
    this.structured = new StructuredMemoryStore(this.db, {
      extractionProfile: options?.extractionProfile,
    });
    this.preloadLimit = clampInt(options?.preloadLimit ?? 400, 20, 2000);
  }

  /** Rebuild in-memory structured memory from append-only alan_memory rows. */
  async preload(): Promise<void> {
    const rows = await query<{ content: string; created_at: string }>(
      `SELECT content, created_at FROM alan_memory
       WHERE workspace_key = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [this.workspaceKey, this.preloadLimit],
    );
    clearStructuredTables(this.db);
    for (const row of rows.reverse()) {
      this.structured.ingest(row.content, {
        timestamp: row.created_at,
        source: 'pg_preload',
      });
    }
  }

  ingest(content: string, options?: { timestamp?: string; source?: string }): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    const timestamp = options?.timestamp ?? new Date().toISOString();
    this.structured.ingest(trimmed, {
      timestamp,
      source: options?.source ?? 'memory_adapter',
    });

    query(
      `INSERT INTO alan_memory (id, workspace_key, content, created_at)
       VALUES (gen_random_uuid()::text, $1, $2, $3)`,
      [this.workspaceKey, trimmed, timestamp],
    ).catch((err) => {
      console.error('[pg-memory] ingest error:', err);
    });
  }

  getPromptContext(options?: PromptMemoryContextOptions): string {
    return this.structured.getPromptContext(options);
  }

  getStructuredSnapshot(options?: {
    factLimit?: number;
    episodeLimit?: number;
    affectiveLimit?: number;
    commitmentLimit?: number;
    includeExpiredFacts?: boolean;
    markEpisodeRecalled?: boolean;
    nowIso?: string;
  }): StructuredMemorySnapshot {
    return this.structured.getStructuredSnapshot(options);
  }

  listFacts(options?: {
    limit?: number;
    includeExpired?: boolean;
    nowIso?: string;
  }): FactMemory[] {
    return this.structured.listFacts(options);
  }

  listEpisodes(options?: {
    limit?: number;
    markRecalled?: boolean;
    recalledAt?: string;
  }): EpisodeMemory[] {
    return this.structured.listEpisodes(options);
  }

  listAffectiveTraces(options?: { limit?: number }): AffectiveTraceMemory[] {
    return this.structured.listAffectiveTraces(options);
  }

  listCommitments(options?: {
    status?: CommitmentMemory['status'] | 'all';
    limit?: number;
  }): CommitmentMemory[] {
    return this.structured.listCommitments(options);
  }

  getDueCommitments(nowIso: string, limit = 5): CommitmentMemory[] {
    return this.structured.getDueCommitments(nowIso, limit);
  }

  getDueCommitmentsForReminder(
    nowIso: string,
    limit = 5,
    cooldownHours = 6,
  ): CommitmentMemory[] {
    return this.structured.getDueCommitmentsForReminder(
      nowIso,
      limit,
      cooldownHours,
    );
  }

  markCommitmentReminded(id: number, remindedAt: string): void {
    this.structured.markCommitmentReminded(id, remindedAt);
  }

  setCommitmentStatus(
    id: number,
    status: CommitmentMemory['status'],
    completedAt?: string,
  ): boolean {
    return this.structured.setCommitmentStatus(id, status, completedAt);
  }

  getCommitmentById(id: number): CommitmentMemory | null {
    return this.structured.getCommitmentById(id);
  }

  autoCloseCommitmentFromUserMessage(
    content: string,
    options?: {
      nowIso?: string;
      limit?: number;
    },
  ): CommitmentMemory | null {
    return this.structured.autoCloseCommitmentFromUserMessage(content, options);
  }

  setExtractionProfile(profile: MemoryExtractionProfile): void {
    this.structured.setExtractionProfile(profile);
  }

  resetExtractionProfile(): void {
    this.structured.resetExtractionProfile();
  }

  getExtractionProfile(): MemoryExtractionProfile {
    return this.structured.getExtractionProfile();
  }

  upsertFact(
    key: string,
    value: string,
    options?: {
      confidence?: number;
      source?: string;
      updatedAt?: string;
      expiresAt?: string | null;
    },
  ): void {
    this.structured.upsertFact(key, value, options);
  }

  addEpisode(
    summary: string,
    options?: {
      salience?: number;
      tags?: string[];
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.structured.addEpisode(summary, options);
  }

  addAffectiveTrace(
    emotion: string,
    summary: string,
    options?: {
      valence?: number;
      intensity?: number;
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.structured.addAffectiveTrace(emotion, summary, options);
  }

  addCommitment(
    content: string,
    options?: {
      dueAt?: string | null;
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.structured.addCommitment(content, options);
  }

  // Legacy compatibility methods
  getAllFacts(): FactMemory[] {
    return this.listFacts({ limit: 200, includeExpired: true });
  }

  getAllEpisodes(): EpisodeMemory[] {
    return this.listEpisodes({ limit: 200 });
  }

  getAllAffectiveTraces(): AffectiveTraceMemory[] {
    return this.listAffectiveTraces({ limit: 200 });
  }

  getOpenCommitments(): CommitmentMemory[] {
    return this.listCommitments({ status: 'open', limit: 200 });
  }

  closeExpiredCommitments(): number {
    return 0;
  }
}

function initStructuredSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companion_facts (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.7,
      source TEXT,
      updated_at TEXT NOT NULL,
      expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS companion_episodes (
      id INTEGER PRIMARY KEY,
      summary TEXT NOT NULL,
      salience REAL NOT NULL DEFAULT 0.5,
      tags TEXT,
      created_at TEXT NOT NULL,
      last_recalled_at TEXT,
      source TEXT
    );
    CREATE TABLE IF NOT EXISTS companion_affective_traces (
      id INTEGER PRIMARY KEY,
      emotion TEXT NOT NULL,
      valence REAL NOT NULL,
      intensity REAL NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      source TEXT
    );
    CREATE TABLE IF NOT EXISTS companion_commitments (
      id INTEGER PRIMARY KEY,
      content TEXT NOT NULL,
      due_at TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      completed_at TEXT,
      source TEXT,
      last_reminded_at TEXT
    );
  `);
}

function clearStructuredTables(db: Database.Database): void {
  db.exec(`
    DELETE FROM companion_facts;
    DELETE FROM companion_episodes;
    DELETE FROM companion_affective_traces;
    DELETE FROM companion_commitments;
  `);
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.floor(value), min), max);
}

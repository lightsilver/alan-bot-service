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
  private persistQueue: Promise<void> = Promise.resolve();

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
    await this.ensurePgStructuredTables();
    const loadedFromStructured = await this.loadFromPgStructuredTables();
    if (loadedFromStructured) {
      return;
    }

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
    await this.persistSnapshotToPg();
  }

  ingest(content: string, options?: { timestamp?: string; source?: string }): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    const timestamp = options?.timestamp ?? new Date().toISOString();
    this.structured.ingest(trimmed, {
      timestamp,
      source: options?.source ?? 'memory_adapter',
    });
    this.schedulePersistSnapshot();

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
    this.schedulePersistSnapshot();
  }

  setCommitmentStatus(
    id: number,
    status: CommitmentMemory['status'],
    completedAt?: string,
  ): boolean {
    const updated = this.structured.setCommitmentStatus(id, status, completedAt);
    if (updated) {
      this.schedulePersistSnapshot();
    }
    return updated;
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
    const closed = this.structured.autoCloseCommitmentFromUserMessage(content, options);
    if (closed) {
      this.schedulePersistSnapshot();
    }
    return closed;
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
    this.schedulePersistSnapshot();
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
    this.schedulePersistSnapshot();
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
    this.schedulePersistSnapshot();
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
    this.schedulePersistSnapshot();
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

  private schedulePersistSnapshot(): void {
    this.persistQueue = this.persistQueue
      .then(() => this.persistSnapshotToPg())
      .catch((err) => {
        console.error('[pg-memory] persist snapshot error:', err);
      });
  }

  private async ensurePgStructuredTables(): Promise<void> {
    await query(`
      CREATE TABLE IF NOT EXISTS alan_memory_facts (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        confidence DOUBLE PRECISION NOT NULL DEFAULT 0.7,
        source TEXT,
        updated_at TEXT NOT NULL,
        expires_at TEXT,
        PRIMARY KEY (workspace_key, id),
        UNIQUE (workspace_key, key)
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS alan_memory_episodes (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        summary TEXT NOT NULL,
        salience DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TEXT NOT NULL,
        last_recalled_at TEXT,
        source TEXT,
        PRIMARY KEY (workspace_key, id)
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS alan_memory_affective_traces (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        emotion TEXT NOT NULL,
        valence DOUBLE PRECISION NOT NULL,
        intensity DOUBLE PRECISION NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        source TEXT,
        PRIMARY KEY (workspace_key, id)
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS alan_memory_commitments (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        content TEXT NOT NULL,
        due_at TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        source TEXT,
        last_reminded_at TEXT,
        PRIMARY KEY (workspace_key, id)
      )
    `);
  }

  private async loadFromPgStructuredTables(): Promise<boolean> {
    const [facts, episodes, affective, commitments] = await Promise.all([
      query<FactMemory & { id: number }>(
        `SELECT id, key, value, confidence, source, updated_at, expires_at
         FROM alan_memory_facts
         WHERE workspace_key = $1
         ORDER BY id ASC`,
        [this.workspaceKey],
      ),
      query<Array<EpisodeMemory & { id: number; tags: unknown }>[number]>(
        `SELECT id, summary, salience, tags, created_at, last_recalled_at, source
         FROM alan_memory_episodes
         WHERE workspace_key = $1
         ORDER BY id ASC`,
        [this.workspaceKey],
      ),
      query<AffectiveTraceMemory & { id: number }>(
        `SELECT id, emotion, valence, intensity, summary, created_at, source
         FROM alan_memory_affective_traces
         WHERE workspace_key = $1
         ORDER BY id ASC`,
        [this.workspaceKey],
      ),
      query<CommitmentMemory & { id: number }>(
        `SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
         FROM alan_memory_commitments
         WHERE workspace_key = $1
         ORDER BY id ASC`,
        [this.workspaceKey],
      ),
    ]);

    if (
      facts.length === 0
      && episodes.length === 0
      && affective.length === 0
      && commitments.length === 0
    ) {
      return false;
    }

    clearStructuredTables(this.db);

    const insertFact = this.db.prepare(`
      INSERT INTO companion_facts (id, key, value, confidence, source, updated_at, expires_at)
      VALUES (@id, @key, @value, @confidence, @source, @updated_at, @expires_at)
    `);
    for (const fact of facts) {
      insertFact.run(fact);
    }

    const insertEpisode = this.db.prepare(`
      INSERT INTO companion_episodes (id, summary, salience, tags, created_at, last_recalled_at, source)
      VALUES (@id, @summary, @salience, @tags, @created_at, @last_recalled_at, @source)
    `);
    for (const episode of episodes) {
      insertEpisode.run({
        ...episode,
        tags: JSON.stringify(parsePgTags(episode.tags)),
      });
    }

    const insertAffective = this.db.prepare(`
      INSERT INTO companion_affective_traces (id, emotion, valence, intensity, summary, created_at, source)
      VALUES (@id, @emotion, @valence, @intensity, @summary, @created_at, @source)
    `);
    for (const item of affective) {
      insertAffective.run(item);
    }

    const insertCommitment = this.db.prepare(`
      INSERT INTO companion_commitments (
        id, content, due_at, status, created_at, completed_at, source, last_reminded_at
      ) VALUES (
        @id, @content, @due_at, @status, @created_at, @completed_at, @source, @last_reminded_at
      )
    `);
    for (const commitment of commitments) {
      insertCommitment.run(commitment);
    }

    return true;
  }

  private async persistSnapshotToPg(): Promise<void> {
    const snapshot = readLocalSnapshot(this.db);

    await query('DELETE FROM alan_memory_facts WHERE workspace_key = $1', [this.workspaceKey]);
    await query('DELETE FROM alan_memory_episodes WHERE workspace_key = $1', [this.workspaceKey]);
    await query('DELETE FROM alan_memory_affective_traces WHERE workspace_key = $1', [this.workspaceKey]);
    await query('DELETE FROM alan_memory_commitments WHERE workspace_key = $1', [this.workspaceKey]);

    for (const fact of snapshot.facts) {
      await query(
        `INSERT INTO alan_memory_facts (
          workspace_key, id, key, value, confidence, source, updated_at, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          this.workspaceKey,
          fact.id,
          fact.key,
          fact.value,
          fact.confidence,
          fact.source,
          fact.updated_at,
          fact.expires_at,
        ],
      );
    }
    for (const episode of snapshot.episodes) {
      await query(
        `INSERT INTO alan_memory_episodes (
          workspace_key, id, summary, salience, tags, created_at, last_recalled_at, source
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          this.workspaceKey,
          episode.id,
          episode.summary,
          episode.salience,
          JSON.stringify(episode.tags),
          episode.created_at,
          episode.last_recalled_at,
          episode.source,
        ],
      );
    }
    for (const item of snapshot.affective) {
      await query(
        `INSERT INTO alan_memory_affective_traces (
          workspace_key, id, emotion, valence, intensity, summary, created_at, source
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          this.workspaceKey,
          item.id,
          item.emotion,
          item.valence,
          item.intensity,
          item.summary,
          item.created_at,
          item.source,
        ],
      );
    }
    for (const commitment of snapshot.commitments) {
      await query(
        `INSERT INTO alan_memory_commitments (
          workspace_key, id, content, due_at, status, created_at, completed_at, source, last_reminded_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          this.workspaceKey,
          commitment.id,
          commitment.content,
          commitment.due_at,
          commitment.status,
          commitment.created_at,
          commitment.completed_at,
          commitment.source,
          commitment.last_reminded_at,
        ],
      );
    }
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

function parsePgTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      return [];
    }
  }
  return [];
}

function readLocalSnapshot(db: Database.Database): StructuredMemorySnapshot {
  const facts = db.prepare(`
    SELECT id, key, value, confidence, source, updated_at, expires_at
    FROM companion_facts
    ORDER BY id ASC
  `).all() as FactMemory[];
  const episodes = db.prepare(`
    SELECT id, summary, salience, tags, created_at, last_recalled_at, source
    FROM companion_episodes
    ORDER BY id ASC
  `).all() as Array<EpisodeMemory & { tags: string | null }>;
  const affective = db.prepare(`
    SELECT id, emotion, valence, intensity, summary, created_at, source
    FROM companion_affective_traces
    ORDER BY id ASC
  `).all() as AffectiveTraceMemory[];
  const commitments = db.prepare(`
    SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
    FROM companion_commitments
    ORDER BY id ASC
  `).all() as CommitmentMemory[];
  return {
    facts,
    episodes: episodes.map((row) => ({
      ...row,
      tags: parsePgTags(row.tags),
    })),
    affective,
    commitments,
  };
}

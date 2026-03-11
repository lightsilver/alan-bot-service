/**
 * PG StructuredMemoryStore adapter for clawti.
 *
 * Uses clawti's PostgreSQL database via clawti-pool.
 * Structured memory tables (alan_memory_facts/episodes/affective_traces/commitments)
 * are auto-created in the `clawti` schema on first use.
 * Legacy append-only `clawti.alan_memory` is maintained for backward compatibility.
 * On preload, structured tables are loaded first; falls back to alan_memory bootstrap.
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
import { clawtiQuery } from './clawti-pool.js';

interface ClawtiStructuredMemoryPgStoreOptions {
  extractionProfile?: MemoryExtractionProfile;
  preloadLimit?: number;
}

export interface StructuredMemoryPgPersistStats {
  flushAttempts: number;
  flushSuccesses: number;
  /**
   * Backward-compatible alias of `flushSuccesses`.
   * Prefer reading `flushSuccesses` in new code.
   */
  flushRuns: number;
  noOpSkips: number;
  flushErrors: number;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  factsUpserts: number;
  factsDeletes: number;
  episodesUpserts: number;
  episodesDeletes: number;
  affectiveUpserts: number;
  affectiveDeletes: number;
  commitmentsUpserts: number;
  commitmentsDeletes: number;
}

interface PersistRunSummary {
  noOp: boolean;
  factsUpserts: number;
  factsDeletes: number;
  episodesUpserts: number;
  episodesDeletes: number;
  affectiveUpserts: number;
  affectiveDeletes: number;
  commitmentsUpserts: number;
  commitmentsDeletes: number;
}

interface MemoryScope {
  workspaceKey: string;
  userId: string | null;
}

function resolveMemoryScope(rawWorkspaceKey: string): MemoryScope {
  const marker = '::user:';
  const index = rawWorkspaceKey.indexOf(marker);
  if (index === -1) {
    return { workspaceKey: rawWorkspaceKey, userId: null };
  }
  return {
    workspaceKey: rawWorkspaceKey.slice(0, index),
    userId: decodeURIComponent(rawWorkspaceKey.slice(index + marker.length)) || null,
  };
}

export class ClawtiStructuredMemoryPgStore {
  private readonly db: Database.Database;
  private readonly structured: StructuredMemoryStore;
  private readonly preloadLimit: number;
  private readonly scope: MemoryScope;
  private persistInFlight: Promise<void> | null = null;
  private persistPending = false;
  private pgStructuredTablesReady = false;
  private lastPersistedSnapshot: StructuredMemorySnapshot | null = null;
  private readonly persistStats: StructuredMemoryPgPersistStats = makeEmptyPersistStats();

  constructor(
    private readonly workspaceKey: string,
    options?: ClawtiStructuredMemoryPgStoreOptions,
  ) {
    this.db = new Database(':memory:');
    initStructuredSchema(this.db);
    this.structured = new StructuredMemoryStore(this.db, {
      extractionProfile: options?.extractionProfile,
    });
    this.preloadLimit = clampInt(options?.preloadLimit ?? 400, 20, 2000);
    this.scope = resolveMemoryScope(this.workspaceKey);
  }

  /** Rebuild in-memory structured memory from append-only clawti.alan_memory rows. */
  async preload(): Promise<void> {
    await this.ensurePgStructuredTables();
    const loadedFromStructured = await this.loadFromPgStructuredTables();
    if (loadedFromStructured) {
      return;
    }

    const rows = this.scope.userId
      ? await clawtiQuery<{ content: string; created_at: string }>(
        `SELECT content, created_at FROM clawti.alan_private_memory
         WHERE workspace_key = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [this.scope.workspaceKey, this.scope.userId, this.preloadLimit],
      )
      : await clawtiQuery<{ content: string; created_at: string }>(
        `SELECT content, created_at FROM clawti.alan_memory
         WHERE workspace_key = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [this.scope.workspaceKey, this.preloadLimit],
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

  primeFromSnapshot(snapshot: StructuredMemorySnapshot): void {
    clearStructuredTables(this.db);

    const insertFact = this.db.prepare(`
      INSERT INTO companion_facts (id, key, value, confidence, source, updated_at, expires_at)
      VALUES (@id, @key, @value, @confidence, @source, @updated_at, @expires_at)
    `);
    for (const fact of snapshot.facts) {
      insertFact.run(fact);
    }

    const insertEpisode = this.db.prepare(`
      INSERT INTO companion_episodes (id, summary, salience, tags, created_at, last_recalled_at, source)
      VALUES (@id, @summary, @salience, @tags, @created_at, @last_recalled_at, @source)
    `);
    for (const episode of snapshot.episodes) {
      insertEpisode.run({
        ...episode,
        tags: JSON.stringify(episode.tags),
      });
    }

    const insertAffective = this.db.prepare(`
      INSERT INTO companion_affective_traces (id, emotion, valence, intensity, summary, created_at, source)
      VALUES (@id, @emotion, @valence, @intensity, @summary, @created_at, @source)
    `);
    for (const item of snapshot.affective) {
      insertAffective.run(item);
    }

    const insertCommitment = this.db.prepare(`
      INSERT INTO companion_commitments (
        id, content, due_at, status, created_at, completed_at, source, last_reminded_at
      ) VALUES (
        @id, @content, @due_at, @status, @created_at, @completed_at, @source, @last_reminded_at
      )
    `);
    for (const commitment of snapshot.commitments) {
      insertCommitment.run(commitment);
    }

    this.lastPersistedSnapshot = cloneSnapshot(snapshot);
  }

  exportSnapshot(): StructuredMemorySnapshot {
    return cloneSnapshot(readLocalSnapshot(this.db));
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

    const appendOnlyWrite = this.scope.userId
      ? clawtiQuery(
        `INSERT INTO clawti.alan_private_memory (id, workspace_key, user_id, content, created_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4)`,
        [this.scope.workspaceKey, this.scope.userId, trimmed, timestamp],
      )
      : clawtiQuery(
        `INSERT INTO clawti.alan_memory (id, workspace_key, content, created_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3)`,
        [this.scope.workspaceKey, trimmed, timestamp],
      );
    appendOnlyWrite.catch((err) => {
      console.error('[clawti-memory] ingest error:', err);
    });
  }

  getPromptContext(options?: PromptMemoryContextOptions): string {
    const context = this.structured.getPromptContext(options);
    // getPromptContext() updates episode last_recalled_at when episodes exist.
    // Persist it so cross-run recall continuity is not lost in PG mode.
    this.schedulePersistSnapshot();
    return context;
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
    const snapshot = this.structured.getStructuredSnapshot(options);
    if (options?.markEpisodeRecalled) {
      this.schedulePersistSnapshot();
    }
    return snapshot;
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
    const episodes = this.structured.listEpisodes(options);
    if (options?.markRecalled) {
      this.schedulePersistSnapshot();
    }
    return episodes;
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

  getPersistStats(): StructuredMemoryPgPersistStats {
    return { ...this.persistStats };
  }

  resetPersistStats(): StructuredMemoryPgPersistStats {
    Object.assign(this.persistStats, makeEmptyPersistStats());
    return { ...this.persistStats };
  }

  private schedulePersistSnapshot(): void {
    this.persistPending = true;
    if (this.persistInFlight) {
      return;
    }
    this.persistInFlight = this.runPersistLoop().finally(() => {
      this.persistInFlight = null;
    });
  }

  private async runPersistLoop(): Promise<void> {
    while (this.persistPending) {
      this.persistPending = false;
      this.persistStats.flushAttempts += 1;
      try {
        const summary = await this.persistSnapshotToPg();
        this.persistStats.flushSuccesses += 1;
        // Keep old field for compatibility with existing callers.
        this.persistStats.flushRuns += 1;
        if (summary.noOp) {
          this.persistStats.noOpSkips += 1;
          continue;
        }
        this.persistStats.factsUpserts += summary.factsUpserts;
        this.persistStats.factsDeletes += summary.factsDeletes;
        this.persistStats.episodesUpserts += summary.episodesUpserts;
        this.persistStats.episodesDeletes += summary.episodesDeletes;
        this.persistStats.affectiveUpserts += summary.affectiveUpserts;
        this.persistStats.affectiveDeletes += summary.affectiveDeletes;
        this.persistStats.commitmentsUpserts += summary.commitmentsUpserts;
        this.persistStats.commitmentsDeletes += summary.commitmentsDeletes;
      } catch (err) {
        this.persistStats.flushErrors += 1;
        this.persistStats.lastErrorAt = new Date().toISOString();
        this.persistStats.lastErrorMessage = errorMessage(err);
        console.error('[clawti-memory] persist snapshot error:', err);
      }
    }
  }

  private async ensurePgStructuredTables(): Promise<void> {
    if (this.pgStructuredTablesReady) {
      return;
    }
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_private_memory (
        id TEXT PRIMARY KEY,
        workspace_key TEXT NOT NULL REFERENCES clawti.vibe_agent(workspace_key) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await clawtiQuery(`
      CREATE INDEX IF NOT EXISTS idx_alan_private_memory_scope_created_at
      ON clawti.alan_private_memory (workspace_key, user_id, created_at DESC)
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_facts (
        workspace_key TEXT NOT NULL,
        user_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        confidence DOUBLE PRECISION NOT NULL DEFAULT 0.7,
        source TEXT,
        updated_at TEXT NOT NULL,
        expires_at TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, user_id, id),
        UNIQUE (workspace_key, user_id, key)
      )
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_episodes (
        workspace_key TEXT NOT NULL,
        user_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        summary TEXT NOT NULL,
        salience DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TEXT NOT NULL,
        last_recalled_at TEXT,
        source TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, user_id, id)
      )
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_affective_traces (
        workspace_key TEXT NOT NULL,
        user_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        emotion TEXT NOT NULL,
        valence DOUBLE PRECISION NOT NULL,
        intensity DOUBLE PRECISION NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        source TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, user_id, id)
      )
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_commitments (
        workspace_key TEXT NOT NULL,
        user_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        content TEXT NOT NULL,
        due_at TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        source TEXT,
        last_reminded_at TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, user_id, id)
      )
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_memory_facts (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        confidence DOUBLE PRECISION NOT NULL DEFAULT 0.7,
        source TEXT,
        updated_at TEXT NOT NULL,
        expires_at TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, id),
        UNIQUE (workspace_key, key)
      )
    `);
    await clawtiQuery(
      'ALTER TABLE clawti.alan_memory_facts ADD COLUMN IF NOT EXISTS row_updated_at TEXT',
    );
    await clawtiQuery(`
      UPDATE clawti.alan_memory_facts
      SET row_updated_at = COALESCE(row_updated_at, updated_at)
      WHERE row_updated_at IS NULL
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_memory_episodes (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        summary TEXT NOT NULL,
        salience DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TEXT NOT NULL,
        last_recalled_at TEXT,
        source TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, id)
      )
    `);
    await clawtiQuery(
      'ALTER TABLE clawti.alan_memory_episodes ADD COLUMN IF NOT EXISTS row_updated_at TEXT',
    );
    await clawtiQuery(`
      UPDATE clawti.alan_memory_episodes
      SET row_updated_at = COALESCE(row_updated_at, last_recalled_at, created_at)
      WHERE row_updated_at IS NULL
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_memory_affective_traces (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        emotion TEXT NOT NULL,
        valence DOUBLE PRECISION NOT NULL,
        intensity DOUBLE PRECISION NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        source TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, id)
      )
    `);
    await clawtiQuery(
      'ALTER TABLE clawti.alan_memory_affective_traces ADD COLUMN IF NOT EXISTS row_updated_at TEXT',
    );
    await clawtiQuery(`
      UPDATE clawti.alan_memory_affective_traces
      SET row_updated_at = COALESCE(row_updated_at, created_at)
      WHERE row_updated_at IS NULL
    `);
    await clawtiQuery(`
      CREATE TABLE IF NOT EXISTS clawti.alan_memory_commitments (
        workspace_key TEXT NOT NULL,
        id INTEGER NOT NULL,
        content TEXT NOT NULL,
        due_at TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        source TEXT,
        last_reminded_at TEXT,
        row_updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_key, id)
      )
    `);
    await clawtiQuery(
      'ALTER TABLE clawti.alan_memory_commitments ADD COLUMN IF NOT EXISTS row_updated_at TEXT',
    );
    await clawtiQuery(`
      UPDATE clawti.alan_memory_commitments
      SET row_updated_at = COALESCE(
        row_updated_at,
        last_reminded_at,
        completed_at,
        created_at
      )
      WHERE row_updated_at IS NULL
    `);
    this.pgStructuredTablesReady = true;
  }

  private async loadFromPgStructuredTables(): Promise<boolean> {
    const queryScope = this.scope.userId
      ? {
        facts: () => clawtiQuery<FactMemory & { id: number }>(
          `SELECT id, key, value, confidence, source, updated_at, expires_at
           FROM clawti.alan_private_memory_facts
           WHERE workspace_key = $1 AND user_id = $2
           ORDER BY id ASC`,
          [this.scope.workspaceKey, this.scope.userId],
        ),
        episodes: () => clawtiQuery<Array<EpisodeMemory & { id: number; tags: unknown }>[number]>(
          `SELECT id, summary, salience, tags, created_at, last_recalled_at, source
           FROM clawti.alan_private_memory_episodes
           WHERE workspace_key = $1 AND user_id = $2
           ORDER BY id ASC`,
          [this.scope.workspaceKey, this.scope.userId],
        ),
        affective: () => clawtiQuery<AffectiveTraceMemory & { id: number }>(
          `SELECT id, emotion, valence, intensity, summary, created_at, source
           FROM clawti.alan_private_memory_affective_traces
           WHERE workspace_key = $1 AND user_id = $2
           ORDER BY id ASC`,
          [this.scope.workspaceKey, this.scope.userId],
        ),
        commitments: () => clawtiQuery<CommitmentMemory & { id: number }>(
          `SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
           FROM clawti.alan_private_memory_commitments
           WHERE workspace_key = $1 AND user_id = $2
           ORDER BY id ASC`,
          [this.scope.workspaceKey, this.scope.userId],
        ),
      }
      : {
        facts: () => clawtiQuery<FactMemory & { id: number }>(
          `SELECT id, key, value, confidence, source, updated_at, expires_at
           FROM clawti.alan_memory_facts
           WHERE workspace_key = $1
           ORDER BY id ASC`,
          [this.scope.workspaceKey],
        ),
        episodes: () => clawtiQuery<Array<EpisodeMemory & { id: number; tags: unknown }>[number]>(
          `SELECT id, summary, salience, tags, created_at, last_recalled_at, source
           FROM clawti.alan_memory_episodes
           WHERE workspace_key = $1
           ORDER BY id ASC`,
          [this.scope.workspaceKey],
        ),
        affective: () => clawtiQuery<AffectiveTraceMemory & { id: number }>(
          `SELECT id, emotion, valence, intensity, summary, created_at, source
           FROM clawti.alan_memory_affective_traces
           WHERE workspace_key = $1
           ORDER BY id ASC`,
          [this.scope.workspaceKey],
        ),
        commitments: () => clawtiQuery<CommitmentMemory & { id: number }>(
          `SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
           FROM clawti.alan_memory_commitments
           WHERE workspace_key = $1
           ORDER BY id ASC`,
          [this.scope.workspaceKey],
        ),
      };

    const [facts, episodes, affective, commitments] = await Promise.all([
      queryScope.facts(),
      queryScope.episodes(),
      queryScope.affective(),
      queryScope.commitments(),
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

    this.lastPersistedSnapshot = readLocalSnapshot(this.db);
    return true;
  }

  private async persistSnapshotToPg(): Promise<PersistRunSummary> {
    await this.ensurePgStructuredTables();
    const snapshot = readLocalSnapshot(this.db);
    const previous = this.lastPersistedSnapshot ?? emptySnapshot();
    if (sameSnapshot(previous, snapshot)) {
      this.lastPersistedSnapshot = cloneSnapshot(snapshot);
      return {
        noOp: true,
        factsUpserts: 0,
        factsDeletes: 0,
        episodesUpserts: 0,
        episodesDeletes: 0,
        affectiveUpserts: 0,
        affectiveDeletes: 0,
        commitmentsUpserts: 0,
        commitmentsDeletes: 0,
      };
    }

    let factsUpserts = 0;
    let factsDeletes = 0;
    let episodesUpserts = 0;
    let episodesDeletes = 0;
    let affectiveUpserts = 0;
    let affectiveDeletes = 0;
    let commitmentsUpserts = 0;
    let commitmentsDeletes = 0;
    const paramsPrefix = this.scope.userId
      ? [this.scope.workspaceKey, this.scope.userId] as const
      : [this.scope.workspaceKey] as const;

    const previousFacts = mapById(previous.facts);
    const currentFacts = mapById(snapshot.facts);
    for (const fact of snapshot.facts) {
      const prev = previousFacts.get(fact.id);
      if (prev && sameFact(prev, fact)) continue;
      const rowUpdatedAt = rowUpdatedAtForFact(fact);
      if (this.scope.userId) {
        await clawtiQuery(
          `INSERT INTO clawti.alan_private_memory_facts (
            workspace_key, user_id, id, key, value, confidence, source, updated_at, expires_at, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (workspace_key, user_id, id) DO UPDATE SET
            key = excluded.key,
            value = excluded.value,
            confidence = excluded.confidence,
            source = excluded.source,
            updated_at = excluded.updated_at,
            expires_at = excluded.expires_at,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_private_memory_facts.row_updated_at`,
          [
            ...paramsPrefix,
            fact.id,
            fact.key,
            fact.value,
            fact.confidence,
            fact.source,
            fact.updated_at,
            fact.expires_at,
            rowUpdatedAt,
          ],
        );
      } else {
        await clawtiQuery(
          `INSERT INTO clawti.alan_memory_facts (
            workspace_key, id, key, value, confidence, source, updated_at, expires_at, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (workspace_key, id) DO UPDATE SET
            key = excluded.key,
            value = excluded.value,
            confidence = excluded.confidence,
            source = excluded.source,
            updated_at = excluded.updated_at,
            expires_at = excluded.expires_at,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_memory_facts.row_updated_at`,
          [
            ...paramsPrefix,
            fact.id,
            fact.key,
            fact.value,
            fact.confidence,
            fact.source,
            fact.updated_at,
            fact.expires_at,
            rowUpdatedAt,
          ],
        );
      }
      factsUpserts += 1;
    }
    for (const prev of previous.facts) {
      if (currentFacts.has(prev.id)) continue;
      const prevRowUpdatedAt = rowUpdatedAtForFact(prev);
      if (this.scope.userId) {
        await clawtiQuery(
          'DELETE FROM clawti.alan_private_memory_facts WHERE workspace_key = $1 AND user_id = $2 AND id = $3 AND row_updated_at <= $4',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      } else {
        await clawtiQuery(
          'DELETE FROM clawti.alan_memory_facts WHERE workspace_key = $1 AND id = $2 AND row_updated_at <= $3',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      }
      factsDeletes += 1;
    }

    const previousEpisodes = mapById(previous.episodes);
    const currentEpisodes = mapById(snapshot.episodes);
    for (const episode of snapshot.episodes) {
      const prev = previousEpisodes.get(episode.id);
      if (prev && sameEpisode(prev, episode)) continue;
      const rowUpdatedAt = rowUpdatedAtForEpisode(episode);
      if (this.scope.userId) {
        await clawtiQuery(
          `INSERT INTO clawti.alan_private_memory_episodes (
            workspace_key, user_id, id, summary, salience, tags, created_at, last_recalled_at, source, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (workspace_key, user_id, id) DO UPDATE SET
            summary = excluded.summary,
            salience = excluded.salience,
            tags = excluded.tags,
            created_at = excluded.created_at,
            last_recalled_at = excluded.last_recalled_at,
            source = excluded.source,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_private_memory_episodes.row_updated_at`,
          [
            ...paramsPrefix,
            episode.id,
            episode.summary,
            episode.salience,
            JSON.stringify(episode.tags),
            episode.created_at,
            episode.last_recalled_at,
            episode.source,
            rowUpdatedAt,
          ],
        );
      } else {
        await clawtiQuery(
          `INSERT INTO clawti.alan_memory_episodes (
            workspace_key, id, summary, salience, tags, created_at, last_recalled_at, source, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (workspace_key, id) DO UPDATE SET
            summary = excluded.summary,
            salience = excluded.salience,
            tags = excluded.tags,
            created_at = excluded.created_at,
            last_recalled_at = excluded.last_recalled_at,
            source = excluded.source,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_memory_episodes.row_updated_at`,
          [
            ...paramsPrefix,
            episode.id,
            episode.summary,
            episode.salience,
            JSON.stringify(episode.tags),
            episode.created_at,
            episode.last_recalled_at,
            episode.source,
            rowUpdatedAt,
          ],
        );
      }
      episodesUpserts += 1;
    }
    for (const prev of previous.episodes) {
      if (currentEpisodes.has(prev.id)) continue;
      const prevRowUpdatedAt = rowUpdatedAtForEpisode(prev);
      if (this.scope.userId) {
        await clawtiQuery(
          'DELETE FROM clawti.alan_private_memory_episodes WHERE workspace_key = $1 AND user_id = $2 AND id = $3 AND row_updated_at <= $4',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      } else {
        await clawtiQuery(
          'DELETE FROM clawti.alan_memory_episodes WHERE workspace_key = $1 AND id = $2 AND row_updated_at <= $3',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      }
      episodesDeletes += 1;
    }

    const previousAffective = mapById(previous.affective);
    const currentAffective = mapById(snapshot.affective);
    for (const item of snapshot.affective) {
      const prev = previousAffective.get(item.id);
      if (prev && sameAffective(prev, item)) continue;
      const rowUpdatedAt = rowUpdatedAtForAffective(item);
      if (this.scope.userId) {
        await clawtiQuery(
          `INSERT INTO clawti.alan_private_memory_affective_traces (
            workspace_key, user_id, id, emotion, valence, intensity, summary, created_at, source, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (workspace_key, user_id, id) DO UPDATE SET
            emotion = excluded.emotion,
            valence = excluded.valence,
            intensity = excluded.intensity,
            summary = excluded.summary,
            created_at = excluded.created_at,
            source = excluded.source,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_private_memory_affective_traces.row_updated_at`,
          [
            ...paramsPrefix,
            item.id,
            item.emotion,
            item.valence,
            item.intensity,
            item.summary,
            item.created_at,
            item.source,
            rowUpdatedAt,
          ],
        );
      } else {
        await clawtiQuery(
          `INSERT INTO clawti.alan_memory_affective_traces (
            workspace_key, id, emotion, valence, intensity, summary, created_at, source, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (workspace_key, id) DO UPDATE SET
            emotion = excluded.emotion,
            valence = excluded.valence,
            intensity = excluded.intensity,
            summary = excluded.summary,
            created_at = excluded.created_at,
            source = excluded.source,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_memory_affective_traces.row_updated_at`,
          [
            ...paramsPrefix,
            item.id,
            item.emotion,
            item.valence,
            item.intensity,
            item.summary,
            item.created_at,
            item.source,
            rowUpdatedAt,
          ],
        );
      }
      affectiveUpserts += 1;
    }
    for (const prev of previous.affective) {
      if (currentAffective.has(prev.id)) continue;
      const prevRowUpdatedAt = rowUpdatedAtForAffective(prev);
      if (this.scope.userId) {
        await clawtiQuery(
          'DELETE FROM clawti.alan_private_memory_affective_traces WHERE workspace_key = $1 AND user_id = $2 AND id = $3 AND row_updated_at <= $4',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      } else {
        await clawtiQuery(
          'DELETE FROM clawti.alan_memory_affective_traces WHERE workspace_key = $1 AND id = $2 AND row_updated_at <= $3',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      }
      affectiveDeletes += 1;
    }

    const previousCommitments = mapById(previous.commitments);
    const currentCommitments = mapById(snapshot.commitments);
    for (const commitment of snapshot.commitments) {
      const prev = previousCommitments.get(commitment.id);
      if (prev && sameCommitment(prev, commitment)) continue;
      const rowUpdatedAt = rowUpdatedAtForCommitment(commitment);
      if (this.scope.userId) {
        await clawtiQuery(
          `INSERT INTO clawti.alan_private_memory_commitments (
            workspace_key, user_id, id, content, due_at, status, created_at, completed_at, source, last_reminded_at, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          ON CONFLICT (workspace_key, user_id, id) DO UPDATE SET
            content = excluded.content,
            due_at = excluded.due_at,
            status = excluded.status,
            created_at = excluded.created_at,
            completed_at = excluded.completed_at,
            source = excluded.source,
            last_reminded_at = excluded.last_reminded_at,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_private_memory_commitments.row_updated_at`,
          [
            ...paramsPrefix,
            commitment.id,
            commitment.content,
            commitment.due_at,
            commitment.status,
            commitment.created_at,
            commitment.completed_at,
            commitment.source,
            commitment.last_reminded_at,
            rowUpdatedAt,
          ],
        );
      } else {
        await clawtiQuery(
          `INSERT INTO clawti.alan_memory_commitments (
            workspace_key, id, content, due_at, status, created_at, completed_at, source, last_reminded_at, row_updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (workspace_key, id) DO UPDATE SET
            content = excluded.content,
            due_at = excluded.due_at,
            status = excluded.status,
            created_at = excluded.created_at,
            completed_at = excluded.completed_at,
            source = excluded.source,
            last_reminded_at = excluded.last_reminded_at,
            row_updated_at = excluded.row_updated_at
          WHERE excluded.row_updated_at >= clawti.alan_memory_commitments.row_updated_at`,
          [
            ...paramsPrefix,
            commitment.id,
            commitment.content,
            commitment.due_at,
            commitment.status,
            commitment.created_at,
            commitment.completed_at,
            commitment.source,
            commitment.last_reminded_at,
            rowUpdatedAt,
          ],
        );
      }
      commitmentsUpserts += 1;
    }
    for (const prev of previous.commitments) {
      if (currentCommitments.has(prev.id)) continue;
      const prevRowUpdatedAt = rowUpdatedAtForCommitment(prev);
      if (this.scope.userId) {
        await clawtiQuery(
          'DELETE FROM clawti.alan_private_memory_commitments WHERE workspace_key = $1 AND user_id = $2 AND id = $3 AND row_updated_at <= $4',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      } else {
        await clawtiQuery(
          'DELETE FROM clawti.alan_memory_commitments WHERE workspace_key = $1 AND id = $2 AND row_updated_at <= $3',
          [...paramsPrefix, prev.id, prevRowUpdatedAt],
        );
      }
      commitmentsDeletes += 1;
    }

    this.lastPersistedSnapshot = cloneSnapshot(snapshot);
    return {
      noOp: false,
      factsUpserts,
      factsDeletes,
      episodesUpserts,
      episodesDeletes,
      affectiveUpserts,
      affectiveDeletes,
      commitmentsUpserts,
      commitmentsDeletes,
    };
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

function emptySnapshot(): StructuredMemorySnapshot {
  return {
    facts: [],
    episodes: [],
    affective: [],
    commitments: [],
  };
}

function cloneSnapshot(snapshot: StructuredMemorySnapshot): StructuredMemorySnapshot {
  return {
    facts: snapshot.facts.map((item) => ({ ...item })),
    episodes: snapshot.episodes.map((item) => ({
      ...item,
      tags: [...item.tags],
    })),
    affective: snapshot.affective.map((item) => ({ ...item })),
    commitments: snapshot.commitments.map((item) => ({ ...item })),
  };
}

function mapById<T extends { id: number }>(rows: T[]): Map<number, T> {
  const mapped = new Map<number, T>();
  for (const row of rows) {
    mapped.set(row.id, row);
  }
  return mapped;
}

function sameFact(a: FactMemory, b: FactMemory): boolean {
  return a.key === b.key
    && a.value === b.value
    && a.confidence === b.confidence
    && a.source === b.source
    && a.updated_at === b.updated_at
    && a.expires_at === b.expires_at;
}

function sameEpisode(a: EpisodeMemory, b: EpisodeMemory): boolean {
  return a.summary === b.summary
    && a.salience === b.salience
    && a.created_at === b.created_at
    && a.last_recalled_at === b.last_recalled_at
    && a.source === b.source
    && sameStringArray(a.tags, b.tags);
}

function sameAffective(a: AffectiveTraceMemory, b: AffectiveTraceMemory): boolean {
  return a.emotion === b.emotion
    && a.valence === b.valence
    && a.intensity === b.intensity
    && a.summary === b.summary
    && a.created_at === b.created_at
    && a.source === b.source;
}

function sameCommitment(a: CommitmentMemory, b: CommitmentMemory): boolean {
  return a.content === b.content
    && a.due_at === b.due_at
    && a.status === b.status
    && a.created_at === b.created_at
    && a.completed_at === b.completed_at
    && a.source === b.source
    && a.last_reminded_at === b.last_reminded_at;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameSnapshot(
  a: StructuredMemorySnapshot,
  b: StructuredMemorySnapshot,
): boolean {
  if (a.facts.length !== b.facts.length) return false;
  if (a.episodes.length !== b.episodes.length) return false;
  if (a.affective.length !== b.affective.length) return false;
  if (a.commitments.length !== b.commitments.length) return false;

  for (let i = 0; i < a.facts.length; i++) {
    if (!sameFact(a.facts[i], b.facts[i])) return false;
  }
  for (let i = 0; i < a.episodes.length; i++) {
    if (!sameEpisode(a.episodes[i], b.episodes[i])) return false;
  }
  for (let i = 0; i < a.affective.length; i++) {
    if (!sameAffective(a.affective[i], b.affective[i])) return false;
  }
  for (let i = 0; i < a.commitments.length; i++) {
    if (!sameCommitment(a.commitments[i], b.commitments[i])) return false;
  }
  return true;
}

function rowUpdatedAtForFact(item: FactMemory): string {
  return item.updated_at;
}

function rowUpdatedAtForEpisode(item: EpisodeMemory): string {
  return maxIsoTimestamp(item.last_recalled_at, item.created_at) ?? item.created_at;
}

function rowUpdatedAtForAffective(item: AffectiveTraceMemory): string {
  return item.created_at;
}

function rowUpdatedAtForCommitment(item: CommitmentMemory): string {
  return maxIsoTimestamp(
    item.last_reminded_at,
    item.completed_at,
    item.created_at,
  ) ?? item.created_at;
}

function maxIsoTimestamp(...values: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  for (const value of values) {
    if (!value) continue;
    if (best === null || value > best) {
      best = value;
    }
  }
  return best;
}

function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return sanitizeErrorMessage(raw);
}

function sanitizeErrorMessage(raw: string): string {
  // Basic redaction for common secret-bearing key names.
  let sanitized = raw.replace(
    /((?:api[_-]?key|authorization|token|password)\s*[:=]\s*)([^\s,;]+)/ig,
    '$1[redacted]',
  );
  const maxLength = 240;
  if (sanitized.length > maxLength) {
    sanitized = `${sanitized.slice(0, maxLength - 3)}...`;
  }
  return sanitized;
}

function makeEmptyPersistStats(): StructuredMemoryPgPersistStats {
  return {
    flushAttempts: 0,
    flushSuccesses: 0,
    flushRuns: 0,
    noOpSkips: 0,
    flushErrors: 0,
    lastErrorAt: null,
    lastErrorMessage: null,
    factsUpserts: 0,
    factsDeletes: 0,
    episodesUpserts: 0,
    episodesDeletes: 0,
    affectiveUpserts: 0,
    affectiveDeletes: 0,
    commitmentsUpserts: 0,
    commitmentsDeletes: 0,
  };
}

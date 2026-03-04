/**
 * PG StructuredMemoryStore — simplified adapter that uses soulvai's `alan_memory` table.
 *
 * The full StructuredMemoryStore has companion_facts/episodes/affective_traces/commitments.
 * For soulvai MVP, we map everything to the simpler alan_memory append-only table,
 * and provide getPromptContext() from recent memory entries.
 */

import type { MemoryExtractionProfile } from '../../memory/types.js';
import { query } from './pool.js';

export class StructuredMemoryPgStore {
  private workspaceKey: string;
  private recentCache: Array<{ content: string; created_at: string }> = [];

  constructor(workspaceKey: string) {
    this.workspaceKey = workspaceKey;
  }

  /** Pre-load recent memories into cache */
  async preload(): Promise<void> {
    const rows = await query<{ content: string; created_at: string }>(
      `SELECT content, created_at FROM alan_memory
       WHERE workspace_key = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [this.workspaceKey],
    );
    this.recentCache = rows.reverse(); // chronological
  }

  /**
   * Ingest a memory entry — writes to alan_memory table.
   */
  ingest(content: string, options?: { timestamp?: string; source?: string }): void {
    const trimmed = content.trim();
    if (!trimmed) return;

    // Append to cache
    this.recentCache.push({
      content: trimmed,
      created_at: options?.timestamp ?? new Date().toISOString(),
    });

    // Fire-and-forget async write
    query(
      `INSERT INTO alan_memory (id, workspace_key, content, created_at)
       VALUES (gen_random_uuid()::text, $1, $2, $3)`,
      [this.workspaceKey, trimmed, options?.timestamp ?? new Date().toISOString()],
    ).catch((err) => {
      console.error('[pg-memory] ingest error:', err);
    });
  }

  /**
   * Get prompt context from recent memory entries.
   * Matches StructuredMemoryStore.getPromptContext() API.
   */
  getPromptContext(): string {
    if (this.recentCache.length === 0) return '';

    const sections: string[] = ['## Memory Snapshot'];
    for (const entry of this.recentCache.slice(-10)) {
      sections.push(`- ${entry.content}`);
    }
    return sections.join('\n');
  }

  // --- Stub methods to match StructuredMemoryStore interface ---

  setExtractionProfile(_profile: MemoryExtractionProfile): void {
    // No-op for PG adapter
  }

  resetExtractionProfile(): void {
    // No-op
  }

  getExtractionProfile(): MemoryExtractionProfile {
    return { facts: [], commitments: [], affective: [] };
  }

  upsertFact(_key: string, _value: string, _meta?: unknown): void {
    // Could be implemented later with a dedicated PG table
  }

  addEpisode(_summary: string, _meta?: unknown): void {
    // Mapped to ingest
  }

  getAllFacts(): unknown[] {
    return [];
  }

  getAllEpisodes(): unknown[] {
    return [];
  }

  getAllAffectiveTraces(): unknown[] {
    return [];
  }

  getOpenCommitments(): unknown[] {
    return [];
  }

  closeExpiredCommitments(): number {
    return 0;
  }
}

/**
 * Clawti WIStore — reads from `clawti.alan_wi_entry` table.
 * Same API as WIStorePgSync but uses clawti pool and schema.
 */

import type { WIEntry } from '../../types/actions.js';
import { clawtiQuery } from './clawti-pool.js';

export class ClawtiWIStorePgSync {
  private cache: WIEntry[] | null = null;

  constructor(private workspaceKey: string) {}

  /** Pre-load all WI entries into cache */
  async preload(): Promise<void> {
    const rows = await clawtiQuery<{
      id: string;
      keys: string[];
      content: string;
      constant: boolean;
      embedding: unknown;
      state_conditions: Record<string, { min?: number; max?: number }> | null;
      temporal_conditions: { after?: string; before?: string; day_of_week?: number[] } | null;
      priority: number;
      enabled: boolean;
    }>(
      `SELECT id, keys, content, constant, embedding,
              state_conditions, temporal_conditions, priority, enabled
       FROM clawti.alan_wi_entry
       WHERE workspace_key = $1 AND enabled = true`,
      [this.workspaceKey],
    );

    this.cache = rows.map((r) => ({
      id: r.id,
      keys: Array.isArray(r.keys) ? r.keys : (typeof r.keys === 'string' ? JSON.parse(r.keys) : []),
      content: r.content,
      constant: r.constant ?? false,
      enabled: r.enabled,
      order: r.priority ?? 0,
      state_conditions: r.state_conditions ?? undefined,
      temporal_conditions: r.temporal_conditions ?? undefined,
      embedding: Array.isArray(r.embedding) ? r.embedding as number[] : undefined,
    }));
  }

  /** Directly set cache from external source (e.g., engine-level cache) */
  setCacheDirectly(entries: WIEntry[]): void {
    this.cache = entries;
  }

  getAllEntries(): WIEntry[] {
    return this.cache ?? [];
  }

  upsertEntry(entry: WIEntry): void {
    this.upsertAsync(entry).catch((err) => {
      console.error('[clawti-wi] upsert error:', err);
    });
  }

  getPendingEmbeddings(): WIEntry[] {
    return (this.cache ?? []).filter((e) => !e.embedding || e.embedding === 'pending');
  }

  deleteCardEntries(): number {
    return 0;
  }

  deleteEntry(_id: string): boolean {
    return false;
  }

  getEntry(id: string): WIEntry | null {
    return this.cache?.find((e) => e.id === id) ?? null;
  }

  updateEmbedding(id: string, embedding: number[]): void {
    clawtiQuery(
      `UPDATE clawti.alan_wi_entry SET embedding = $1 WHERE id = $2 AND workspace_key = $3`,
      [JSON.stringify(embedding), id, this.workspaceKey],
    ).catch((err) => {
      console.error('[clawti-wi] updateEmbedding error:', err);
    });
  }

  private async upsertAsync(entry: WIEntry): Promise<void> {
    await clawtiQuery(
      `INSERT INTO clawti.alan_wi_entry (id, workspace_key, keys, content, constant, state_conditions, temporal_conditions, priority, enabled, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (id) DO UPDATE SET
         keys = $3, content = $4, constant = $5,
         state_conditions = $6, temporal_conditions = $7,
         priority = $8, enabled = $9, updated_at = NOW()`,
      [
        entry.id,
        this.workspaceKey,
        JSON.stringify(entry.keys ?? []),
        entry.content,
        entry.constant ?? false,
        entry.state_conditions ? JSON.stringify(entry.state_conditions) : null,
        entry.temporal_conditions ? JSON.stringify(entry.temporal_conditions) : null,
        entry.order ?? 0,
        entry.enabled ?? true,
      ],
    );
  }
}

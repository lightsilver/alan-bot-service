/**
 * PG EmotionStateStore — same API as EmotionStateStore (file-based),
 * backed by soulvai's `alan_emotion` table.
 *
 * API: read(workspacePath) / write(workspacePath, snapshot)
 * For soulvai, workspacePath = workspaceKey = "userId_creatureId"
 */

import type { EmotionSnapshot } from '../../types/index.js';
import { query, queryOne } from './pool.js';

export class EmotionStatePgStore {
  read(workspaceKey: string): EmotionSnapshot | null {
    // Synchronous signature matching file-based store, but we use sync wrapper
    // Pipeline will need to await — see PgEmotionStateStoreAsync
    throw new Error('Use EmotionStatePgStoreAsync.read() instead');
  }

  write(workspaceKey: string, snapshot: EmotionSnapshot): boolean {
    throw new Error('Use EmotionStatePgStoreAsync.write() instead');
  }
}

/**
 * Async PG EmotionStateStore.
 * The Pipeline on main calls emotionStore.read() synchronously, so we provide
 * a wrapper that pre-loads the state before pipeline execution.
 */
export class EmotionStatePgStoreAsync {
  private cache = new Map<string, EmotionSnapshot | null>();

  /** Pre-load emotion state into cache before pipeline run */
  async preload(workspaceKey: string): Promise<void> {
    const row = await queryOne<{ snapshot: EmotionSnapshot }>(
      'SELECT snapshot FROM alan_emotion WHERE workspace_key = $1',
      [workspaceKey],
    );
    this.cache.set(workspaceKey, row?.snapshot ?? null);
  }

  /** Synchronous read from cache (must call preload first) */
  read(workspaceKey: string): EmotionSnapshot | null {
    return this.cache.get(workspaceKey) ?? null;
  }

  /** Synchronous write to cache + async flush to PG */
  write(workspaceKey: string, snapshot: EmotionSnapshot): boolean {
    this.cache.set(workspaceKey, snapshot);
    // Fire-and-forget write to PG
    this.flush(workspaceKey, snapshot).catch((err) => {
      console.error('[pg-emotion] flush error:', err);
    });
    return true;
  }

  /** Flush snapshot to PG */
  async flush(workspaceKey: string, snapshot: EmotionSnapshot): Promise<void> {
    await query(
      `INSERT INTO alan_emotion (workspace_key, snapshot, version, updated_at)
       VALUES ($1, $2, 1, NOW())
       ON CONFLICT (workspace_key) DO UPDATE SET
         snapshot = $2,
         version = alan_emotion.version + 1,
         updated_at = NOW()`,
      [workspaceKey, JSON.stringify(snapshot)],
    );
  }
}

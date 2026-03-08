/**
 * Clawti EmotionStateStore — reads/writes from `clawti.alan_emotion` table.
 * Same API as EmotionStatePgStoreAsync but uses clawti pool and schema.
 */

import type { EmotionSnapshot } from '../../types/index.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

export class ClawtiEmotionStatePgStoreAsync {
  private cache = new Map<string, EmotionSnapshot | null>();

  /** Pre-load emotion state into cache before pipeline run */
  async preload(workspaceKey: string): Promise<void> {
    const row = await clawtiQueryOne<{ snapshot: EmotionSnapshot }>(
      'SELECT snapshot FROM clawti.alan_emotion WHERE workspace_key = $1',
      [workspaceKey],
    );
    this.cache.set(workspaceKey, row?.snapshot ?? null);
  }

  setCacheDirectly(workspaceKey: string, snapshot: EmotionSnapshot | null): void {
    this.cache.set(workspaceKey, cloneEmotionSnapshot(snapshot));
  }

  getCachedSnapshot(workspaceKey: string): EmotionSnapshot | null {
    return cloneEmotionSnapshot(this.cache.get(workspaceKey) ?? null);
  }

  /** Synchronous read from cache (must call preload first) */
  read(workspaceKey: string): EmotionSnapshot | null {
    return this.cache.get(workspaceKey) ?? null;
  }

  /** Synchronous write to cache + async flush to PG */
  write(workspaceKey: string, snapshot: EmotionSnapshot): boolean {
    this.cache.set(workspaceKey, snapshot);
    this.flush(workspaceKey, snapshot).catch((err) => {
      console.error('[clawti-emotion] flush error:', err);
    });
    return true;
  }

  /** Flush snapshot to PG */
  async flush(workspaceKey: string, snapshot: EmotionSnapshot): Promise<void> {
    await clawtiQuery(
      `INSERT INTO clawti.alan_emotion (workspace_key, snapshot, version, updated_at)
       VALUES ($1, $2, 1, NOW())
       ON CONFLICT (workspace_key) DO UPDATE SET
         snapshot = $2,
         version = clawti.alan_emotion.version + 1,
         updated_at = NOW()`,
      [workspaceKey, JSON.stringify(snapshot)],
    );
  }
}

function cloneEmotionSnapshot(
  snapshot: EmotionSnapshot | null,
): EmotionSnapshot | null {
  if (!snapshot) return null;
  return JSON.parse(JSON.stringify(snapshot)) as EmotionSnapshot;
}

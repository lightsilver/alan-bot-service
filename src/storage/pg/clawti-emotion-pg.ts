/**
 * Clawti EmotionStateStore — reads/writes from `clawti.alan_emotion` table.
 * Same API as EmotionStatePgStoreAsync but uses clawti pool and schema.
 */

import type { EmotionSnapshot } from '../../types/index.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

interface EmotionScope {
  workspaceKey: string;
  userId: string | null;
}

function resolveEmotionScope(rawWorkspaceKey: string): EmotionScope {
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

export class ClawtiEmotionStatePgStoreAsync {
  private cache = new Map<string, EmotionSnapshot | null>();

  /** Pre-load emotion state into cache before pipeline run */
  async preload(workspaceKey: string): Promise<void> {
    const scope = resolveEmotionScope(workspaceKey);
    if (scope.userId) {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion (
          workspace_key TEXT NOT NULL REFERENCES clawti.vibe_agent(workspace_key) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          snapshot JSONB NOT NULL,
          version INT NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (workspace_key, user_id)
        )
      `);
    }
    const row = scope.userId
      ? await clawtiQueryOne<{ snapshot: EmotionSnapshot }>(
        `SELECT snapshot
         FROM clawti.alan_private_emotion
         WHERE workspace_key = $1 AND user_id = $2`,
        [scope.workspaceKey, scope.userId],
      )
      : await clawtiQueryOne<{ snapshot: EmotionSnapshot }>(
        'SELECT snapshot FROM clawti.alan_emotion WHERE workspace_key = $1',
        [scope.workspaceKey],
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
    const scope = resolveEmotionScope(workspaceKey);
    if (scope.userId) {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion (
          workspace_key TEXT NOT NULL REFERENCES clawti.vibe_agent(workspace_key) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          snapshot JSONB NOT NULL,
          version INT NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (workspace_key, user_id)
        )
      `);
      await clawtiQuery(
        `INSERT INTO clawti.alan_private_emotion (workspace_key, user_id, snapshot, version, updated_at)
         VALUES ($1, $2, $3, 1, NOW())
         ON CONFLICT (workspace_key, user_id) DO UPDATE SET
           snapshot = $3,
           version = clawti.alan_private_emotion.version + 1,
           updated_at = NOW()`,
        [scope.workspaceKey, scope.userId, JSON.stringify(snapshot)],
      );
      return;
    }
    await clawtiQuery(
      `INSERT INTO clawti.alan_emotion (workspace_key, snapshot, version, updated_at)
       VALUES ($1, $2, 1, NOW())
       ON CONFLICT (workspace_key) DO UPDATE SET
         snapshot = $2,
         version = clawti.alan_emotion.version + 1,
         updated_at = NOW()`,
      [scope.workspaceKey, JSON.stringify(snapshot)],
    );
  }
}

function cloneEmotionSnapshot(
  snapshot: EmotionSnapshot | null,
): EmotionSnapshot | null {
  if (!snapshot) return null;
  return JSON.parse(JSON.stringify(snapshot)) as EmotionSnapshot;
}

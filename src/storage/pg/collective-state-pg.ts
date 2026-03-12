import { randomUUID } from 'node:crypto';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

type CollectiveSnapshotRow = {
  snapshot: unknown;
  version: number | string;
  updated_at: string;
};

const REDACTED_PAYLOAD_KEYS = new Set([
  'content',
  'raw_content',
  'private_text',
  'user_message',
  'assistant_message',
  'transcript',
]);

function sanitizeCollectivePayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (REDACTED_PAYLOAD_KEYS.has(key)) continue;
    sanitized[key] = value;
  }
  return sanitized;
}

export async function appendCollectiveEvent(input: {
  workspace_key: string;
  actor_user_id?: string;
  event_type: string;
  visibility: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const payload = sanitizeCollectivePayload(input.payload);
  await clawtiQuery(
    `INSERT INTO clawti.alan_collective_event_log (
       id, workspace_key, actor_user_id, event_type, visibility, payload, created_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6::jsonb, NOW()
     )`,
    [
      randomUUID(),
      input.workspace_key,
      input.actor_user_id ?? null,
      input.event_type,
      input.visibility,
      JSON.stringify(payload),
    ],
  );
}

export async function loadCollectiveSnapshot(workspaceKey: string): Promise<{
  snapshot: Record<string, unknown>;
  version: number;
  updated_at: string | null;
}> {
  const row = await clawtiQueryOne<CollectiveSnapshotRow>(
    `SELECT snapshot, version, updated_at
     FROM clawti.alan_collective_snapshot
     WHERE workspace_key = $1`,
    [workspaceKey],
  );
  return {
    snapshot: row?.snapshot && typeof row.snapshot === 'object' && !Array.isArray(row.snapshot)
      ? row.snapshot as Record<string, unknown>
      : {},
    version: Number(row?.version ?? 0) || 0,
    updated_at: row?.updated_at ?? null,
  };
}

export async function saveCollectiveSnapshot(input: {
  workspace_key: string;
  snapshot: Record<string, unknown>;
  version: number;
}): Promise<void> {
  await clawtiQuery(
    `INSERT INTO clawti.alan_collective_snapshot (workspace_key, snapshot, version, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (workspace_key)
     DO UPDATE SET snapshot = EXCLUDED.snapshot, version = EXCLUDED.version, updated_at = NOW()`,
    [
      input.workspace_key,
      JSON.stringify(input.snapshot),
      input.version,
    ],
  );
}

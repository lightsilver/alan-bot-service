import type { CoordinatorMetrics } from '../../types/actions.js';
import type { PipelineTraceRecord } from '../traces.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

interface MetricsRow {
  data?: unknown;
  metrics?: unknown;
}

interface TraceRow {
  record: unknown;
}

let ensureObservabilityTablesPromise: Promise<void> | null = null;

function clampLimit(value: number | undefined, fallback: number, max = 200): number {
  if (!Number.isFinite(value) || (value ?? 0) <= 0) return fallback;
  return Math.min(Math.trunc(value as number), max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalizeMetrics(value: unknown): CoordinatorMetrics | null {
  if (!isRecord(value)) return null;
  if (typeof value.timestamp !== 'string') return null;
  if (typeof value.trigger !== 'string') return null;
  if (typeof value.duration_ms !== 'number') return null;
  if (!isRecord(value.token_usage)) return null;
  return value as unknown as CoordinatorMetrics;
}

function normalizeTraceRecord(value: unknown): PipelineTraceRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.trace_id !== 'string') return null;
  if (typeof value.timestamp !== 'string') return null;
  if (!isRecord(value.event)) return null;
  return value as unknown as PipelineTraceRecord;
}

async function ensureObservabilityTables(): Promise<void> {
  if (!ensureObservabilityTablesPromise) {
    ensureObservabilityTablesPromise = (async () => {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_metrics (
          id TEXT PRIMARY KEY,
          workspace_key TEXT NOT NULL,
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_clawti_alan_metrics_workspace_created
        ON clawti.alan_metrics (workspace_key, created_at DESC)
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_traces (
          trace_id TEXT PRIMARY KEY,
          workspace_key TEXT NOT NULL,
          record JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_clawti_alan_traces_workspace_created
        ON clawti.alan_traces (workspace_key, created_at DESC)
      `);
    })().catch((err) => {
      ensureObservabilityTablesPromise = null;
      throw err;
    });
  }
  await ensureObservabilityTablesPromise;
}

export async function persistClawtiObservability(input: {
  workspaceKey: string;
  traceId?: string | null;
  metrics?: CoordinatorMetrics | null;
  traceRecord?: PipelineTraceRecord | null;
}): Promise<void> {
  const traceId = input.traceId?.trim();
  if (!traceId) return;

  await ensureObservabilityTables();

  if (input.metrics) {
    await clawtiQuery(
      `INSERT INTO clawti.alan_metrics (
         id, workspace_key, data, created_at
       ) VALUES ($1, $2, $3::jsonb, $4::timestamptz)
       ON CONFLICT (id)
       DO UPDATE SET
         workspace_key = EXCLUDED.workspace_key,
         data = EXCLUDED.data,
         created_at = EXCLUDED.created_at`,
      [
        traceId,
        input.workspaceKey,
        JSON.stringify(input.metrics),
        input.metrics.timestamp,
      ],
    );
  }

  if (input.traceRecord) {
    await clawtiQuery(
      `INSERT INTO clawti.alan_traces (
         trace_id, workspace_key, record, created_at
       ) VALUES ($1, $2, $3::jsonb, $4::timestamptz)
       ON CONFLICT (trace_id)
       DO UPDATE SET
         workspace_key = EXCLUDED.workspace_key,
         record = EXCLUDED.record,
         created_at = EXCLUDED.created_at`,
      [
        traceId,
        input.workspaceKey,
        JSON.stringify(input.traceRecord),
        input.traceRecord.timestamp,
      ],
    );
  }
}

export async function listClawtiMetrics(input: {
  workspaceKey: string;
  limit?: number;
}): Promise<CoordinatorMetrics[]> {
  await ensureObservabilityTables();
  const rows = await clawtiQuery<MetricsRow>(
    `SELECT data
     FROM clawti.alan_metrics
     WHERE workspace_key = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [input.workspaceKey, clampLimit(input.limit, 20, 500)],
  );
  return rows
    .map((row) => normalizeMetrics(row.data ?? row.metrics))
    .filter((row): row is CoordinatorMetrics => row !== null);
}

export async function listClawtiTraces(input: {
  workspaceKey: string;
  limit?: number;
}): Promise<PipelineTraceRecord[]> {
  await ensureObservabilityTables();
  const rows = await clawtiQuery<TraceRow>(
    `SELECT record
     FROM clawti.alan_traces
     WHERE workspace_key = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [input.workspaceKey, clampLimit(input.limit, 20)],
  );
  return rows
    .map((row) => normalizeTraceRecord(row.record))
    .filter((row): row is PipelineTraceRecord => row !== null);
}

export async function getClawtiTraceById(input: {
  workspaceKey: string;
  traceId: string;
}): Promise<PipelineTraceRecord | null> {
  await ensureObservabilityTables();
  const row = await clawtiQueryOne<TraceRow>(
    `SELECT record
     FROM clawti.alan_traces
     WHERE workspace_key = $1 AND trace_id = $2`,
    [input.workspaceKey, input.traceId],
  );
  return normalizeTraceRecord(row?.record);
}

export function resetClawtiObservabilityPgForTest(): void {
  ensureObservabilityTablesPromise = null;
}

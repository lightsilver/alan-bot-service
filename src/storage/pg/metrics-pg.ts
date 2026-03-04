/**
 * PG MetricsWriter — same API as MetricsWriter (file-based),
 * backed by soulvai's `alan_metrics` table.
 */

import type { CoordinatorMetrics } from '../../types/actions.js';
import { query } from './pool.js';

export class MetricsPgWriter {
  constructor(private workspaceKey: string) {}

  write(metrics: CoordinatorMetrics): void {
    // Fire-and-forget async write
    query(
      `INSERT INTO alan_metrics (id, workspace_key, data, created_at)
       VALUES (gen_random_uuid()::text, $1, $2, NOW())`,
      [this.workspaceKey, JSON.stringify(metrics)],
    ).catch((err) => {
      console.error('[pg-metrics] write error:', err);
    });
  }

  getRecent(n: number): CoordinatorMetrics[] {
    // Synchronous stub — not critical for pipeline operation
    return [];
  }

  cleanup(): void {
    // No-op — PG handles retention separately
  }
}

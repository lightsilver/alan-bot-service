/**
 * Audit full-path overlay health from production traces.
 *
 * Reports how many recent reactive traces have:
 * - relationship_context present
 * - request_behavior_overlay present
 * - __behavior_runtime_context present
 * - entry_mode breakdown
 *
 * Usage:
 *   node --import tsx scripts/audit-full-path-overlay-health.ts [--days=7]
 */
import { Client } from 'pg';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

const args = process.argv.slice(2);
const daysFlag = args.find(a => a.startsWith('--days='));
const days = daysFlag ? parseInt(daysFlag.split('=')[1], 10) : 7;

interface TraceRow {
  entry_mode: string | null;
  has_relationship_context: boolean;
  has_behavior_overlay: boolean;
  has_behavior_runtime_context: boolean;
  workspace_key: string;
}

async function main() {
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();

  try {
    // Query recent reactive traces
    const result = await client.query<TraceRow>(
      `
        SELECT
          t.record->'kernel_entry'->>'entry_mode' AS entry_mode,
          (t.record->'event'->'metadata'->'relationship_context') IS NOT NULL AS has_relationship_context,
          (t.record->'event'->'metadata'->'request_behavior_overlay') IS NOT NULL AS has_behavior_overlay,
          (
            (t.record->'event'->'metadata'->'__behavior_runtime_context') IS NOT NULL
            OR (t.record->'stage_envelope'->'full_path_evidence'->'prompt_context'->'behavior_runtime_context') IS NOT NULL
          ) AS has_behavior_runtime_context,
          t.workspace_key
        FROM ${qualifiedTable(schema, 'alan_traces')} t
        WHERE t.created_at > NOW() - INTERVAL '${days} days'
          AND COALESCE(
            t.record->'event'->>'trigger',
            t.record->'metrics'->>'trigger',
            ''
          ) IN ('user_message', 'direct_message')
        ORDER BY t.created_at DESC
        LIMIT 2000
      `,
    );

    const rows = result.rows;
    if (rows.length === 0) {
      console.log(`No reactive traces found in the last ${days} days.`);
      return;
    }

    // Aggregate
    const total = rows.length;
    const entryModes: Record<string, number> = {};
    let hasRelCtx = 0;
    let hasBehaviorOverlay = 0;
    let hasBehaviorRuntimeCtx = 0;
    const workspacesMissingOverlay = new Map<string, number>();

    for (const row of rows) {
      const mode = row.entry_mode ?? 'null';
      entryModes[mode] = (entryModes[mode] ?? 0) + 1;
      if (row.has_relationship_context) hasRelCtx++;
      if (row.has_behavior_overlay) hasBehaviorOverlay++;
      if (row.has_behavior_runtime_context) hasBehaviorRuntimeCtx++;
      if (!row.has_relationship_context && !row.has_behavior_overlay) {
        workspacesMissingOverlay.set(
          row.workspace_key,
          (workspacesMissingOverlay.get(row.workspace_key) ?? 0) + 1,
        );
      }
    }

    console.log(`\n=== Full-Path Overlay Health Audit (last ${days} days) ===\n`);
    console.log(`Total reactive traces: ${total}`);
    console.log(`\nEntry mode breakdown:`);
    for (const [mode, count] of Object.entries(entryModes).sort((a, b) => b[1] - a[1])) {
      console.log(`  ${mode}: ${count} (${((count / total) * 100).toFixed(1)}%)`);
    }
    console.log(`\nOverlay presence:`);
    console.log(`  relationship_context:        ${hasRelCtx}/${total} (${((hasRelCtx / total) * 100).toFixed(1)}%)`);
    console.log(`  request_behavior_overlay:    ${hasBehaviorOverlay}/${total} (${((hasBehaviorOverlay / total) * 100).toFixed(1)}%)`);
    console.log(`  __behavior_runtime_context:  ${hasBehaviorRuntimeCtx}/${total} (${((hasBehaviorRuntimeCtx / total) * 100).toFixed(1)}%)`);

    if (workspacesMissingOverlay.size > 0) {
      const topMissing = [...workspacesMissingOverlay.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);
      console.log(`\nTop workspaces missing both overlays:`);
      for (const [ws, count] of topMissing) {
        console.log(`  ${ws}: ${count} traces`);
      }
    }

    // Verdict
    const overlayRate = (hasRelCtx + hasBehaviorOverlay) / (2 * total);
    console.log(`\n--- Verdict ---`);
    if (overlayRate > 0.8) {
      console.log(`✓ Overlay health looks good (${(overlayRate * 100).toFixed(0)}% coverage)`);
    } else if (overlayRate > 0.3) {
      console.log(`⚠ Partial overlay coverage (${(overlayRate * 100).toFixed(0)}%) — check soulvai2 injection`);
    } else {
      console.log(`✗ Low overlay coverage (${(overlayRate * 100).toFixed(0)}%) — overlay injection likely broken`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});

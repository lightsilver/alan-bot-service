import { Client } from 'pg';
import type { FieldAuditReport } from '../src/types/debug.js';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

function usage(): never {
  console.error('Usage: node --import tsx scripts/verify-full-path-field-audit.ts --workspace-key <key> [--trace-id <id>] [--latest <n>]');
  process.exit(1);
}

function getArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function normalizeFieldAudit(value: unknown): FieldAuditReport | null {
  const report = asRecord(value);
  if (!report) return null;
  if (report.mode !== 'summary' && report.mode !== 'verbose') return null;
  if (!Array.isArray(report.witnesses)) return null;
  return report as unknown as FieldAuditReport;
}

async function main() {
  const workspaceKey = getArg('--workspace-key');
  if (!workspaceKey) usage();

  const traceId = getArg('--trace-id');
  const latest = Number.parseInt(getArg('--latest') ?? '1', 10);
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const table = qualifiedTable(schema, 'alan_traces');
    const rows = traceId
      ? await client.query(
        `select trace_id, record
           from ${table}
          where workspace_key = $1
            and trace_id = $2
          limit 1`,
        [workspaceKey, traceId],
      )
      : await client.query(
        `select trace_id, record
           from ${table}
          where workspace_key = $1
          order by created_at desc
          limit $2`,
        [workspaceKey, Number.isFinite(latest) && latest > 0 ? latest : 1],
      );

    if (rows.rows.length === 0) {
      console.error(`No traces found for workspace_key=${workspaceKey}${traceId ? ` trace_id=${traceId}` : ''}`);
      process.exit(1);
    }

    for (const row of rows.rows) {
      const record = asRecord(row.record);
      const stageEnvelope = asRecord(record?.stage_envelope);
      const fullPathEvidence = asRecord(stageEnvelope?.full_path_evidence);
      const fieldAudit = normalizeFieldAudit(fullPathEvidence?.field_audit);
      if (!fieldAudit) {
        console.error(`Trace ${String(row.trace_id)} does not contain full_path_evidence.field_audit`);
        process.exitCode = 1;
        continue;
      }

      console.log(`Trace: ${String(row.trace_id)}`);
      console.log(`Mode: ${fieldAudit.mode}`);
      console.log(
        `Summary: total=${fieldAudit.summary.total_fields} verified=${fieldAudit.summary.verified} expected_empty=${fieldAudit.summary.expected_empty} expected_static=${fieldAudit.summary.expected_static} missing=${fieldAudit.summary.missing_evidence}`,
      );
      console.log('');
      for (const witness of fieldAudit.witnesses) {
        const phases = witness.observations.map((obs) => `${obs.phase}:${obs.module}`).join(',') || 'none';
        const consumedBy = witness.consumed_by.join(',') || 'none';
        console.log(
          `${witness.field}\n  verdict=${witness.verdict}\n  consumed_by=${consumedBy}\n  phases=${phases}\n  pre=${JSON.stringify(witness.pre_value)}\n  input=${JSON.stringify(witness.input_value)}\n  computed=${JSON.stringify(witness.computed_value)}\n  post=${JSON.stringify(witness.post_value)}\n`,
        );
      }
    }
  } finally {
    await client.end();
  }
}

await main();

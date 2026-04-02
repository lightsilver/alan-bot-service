import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import type { FieldAuditReport, FieldAuditWitness } from '../src/types/debug.js';
import { resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

type MatrixRow = {
  field: string;
  layer: string;
  verdict: string;
  consumed_by: string;
  phases: string;
  source: string;
  pre_value: string;
  input_value: string;
  computed_value: string;
  post_value: string;
  notes: string;
};

function getArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function usage(): never {
  console.error('Usage: node --import tsx scripts/export-field-contract-matrix.ts --workspace-key <key> --trace-id <id> [--date YYYY-MM-DD]');
  process.exit(1);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeFieldAudit(value: unknown): FieldAuditReport {
  const report = asRecord(value);
  if (!report) throw new Error('field_audit payload is not an object');
  if (!Array.isArray(report.witnesses)) throw new Error('field_audit payload missing witnesses');
  return report as unknown as FieldAuditReport;
}

function stringify(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function toRow(witness: FieldAuditWitness): MatrixRow {
  return {
    field: witness.field,
    layer: witness.layer,
    verdict: witness.verdict,
    consumed_by: witness.consumed_by.join(' | '),
    phases: witness.observations.map((item) => `${item.phase}:${item.module}`).join(' | '),
    source: witness.source.join(' | '),
    pre_value: stringify(witness.pre_value),
    input_value: stringify(witness.input_value),
    computed_value: stringify(witness.computed_value),
    post_value: stringify(witness.post_value),
    notes: witness.notes.join(' | '),
  };
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function writeCsv(filePath: string, rows: MatrixRow[]) {
  const headers = Object.keys(rows[0] ?? {}) as Array<keyof MatrixRow>;
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((key) => csvEscape(String(row[key] ?? ''))).join(',')),
  ];
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
}

function writeJson(filePath: string, payload: unknown) {
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function writeSpreadsheetXml(filePath: string, rows: MatrixRow[]) {
  const headers = Object.keys(rows[0] ?? {}) as Array<keyof MatrixRow>;
  const cells = (values: string[]) =>
    values
      .map((value) => `<Cell><Data ss:Type="String">${xmlEscape(value)}</Data></Cell>`)
      .join('');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="FieldContractMatrix">
    <Table>
      <Row>${cells(headers.map(String))}</Row>
      ${rows.map((row) => `<Row>${cells(headers.map((key) => String(row[key] ?? '')))}</Row>`).join('\n')}
    </Table>
  </Worksheet>
</Workbook>`;
  fs.writeFileSync(filePath, xml, 'utf8');
}

function writeMarkdown(filePath: string, report: FieldAuditReport, rows: MatrixRow[], traceId: string, workspaceKey: string) {
  const lines = [
    '# Field Contract Matrix',
    '',
    `Date: ${new Date().toISOString()}`,
    '',
    `Trace: \`${traceId}\``,
    `Workspace: \`${workspaceKey}\``,
    `Mode: \`${report.mode}\``,
    '',
    `Summary: total=${report.summary.total_fields}, verified=${report.summary.verified}, expected_empty=${report.summary.expected_empty}, expected_static=${report.summary.expected_static}, missing=${report.summary.missing_evidence}`,
    '',
    '| Field | Layer | Verdict | Consumed By | Phases | Source | Input | Computed | Post | Notes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row.field} | ${row.layer} | ${row.verdict} | ${row.consumed_by || '—'} | ${row.phases || '—'} | ${row.source || '—'} | ${row.input_value || '—'} | ${row.computed_value || '—'} | ${row.post_value || '—'} | ${row.notes || '—'} |`),
    '',
  ];
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
}

async function main() {
  const workspaceKey = getArg('--workspace-key');
  const traceId = getArg('--trace-id');
  const date = getArg('--date') ?? new Date().toISOString().slice(0, 10);
  if (!workspaceKey || !traceId) usage();

  const { connectionString } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query(
      `select record
         from soulvai2.alan_traces
        where workspace_key = $1
          and trace_id = $2
        limit 1`,
      [workspaceKey, traceId],
    );
    const record = asRecord(result.rows[0]?.record);
    if (!record) throw new Error(`Trace not found: ${traceId}`);
    const stageEnvelope = asRecord(record.stage_envelope);
    const fullPathEvidence = asRecord(stageEnvelope?.full_path_evidence);
    const fieldAudit = normalizeFieldAudit(fullPathEvidence?.field_audit);

    const rows = fieldAudit.witnesses.map(toRow);
    const outDir = path.join(process.cwd(), 'reports');
    fs.mkdirSync(outDir, { recursive: true });
    const base = path.join(outDir, `field-contract-matrix-${date}`);

    writeJson(`${base}.json`, {
      generated_at: new Date().toISOString(),
      trace_id: traceId,
      workspace_key: workspaceKey,
      report: fieldAudit,
      rows,
    });
    writeCsv(`${base}.csv`, rows);
    writeSpreadsheetXml(`${base}.xml`, rows);
    writeMarkdown(`${base}.md`, fieldAudit, rows, traceId, workspaceKey);

    console.log(JSON.stringify({
      trace_id: traceId,
      workspace_key: workspaceKey,
      files: [`${base}.json`, `${base}.csv`, `${base}.xml`, `${base}.md`],
      summary: fieldAudit.summary,
    }, null, 2));
  } finally {
    await client.end();
  }
}

await main();

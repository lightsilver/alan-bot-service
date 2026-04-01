import fs from 'node:fs';
import path from 'node:path';

type FieldRow = {
  layer: string;
  field: string;
  actions: string;
  full_status: string;
  limited_status: string;
  production_status: string;
  verified_by: string;
  evidence: string;
  live_data_backfill: string;
  notes: string;
  todo: string;
};

type ProblemRow = FieldRow & {
  priority_band: 'P0' | 'P1' | 'P2';
  problem_summary: string;
  required_fix: string;
};

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function parseCsv(text: string): FieldRow[] {
  const lines = text.trim().split('\n');
  const headers = lines[0]!.split(',');
  return lines.slice(1).map((line) => {
    const values: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      const next = line[i + 1];
      if (ch === '"') {
        if (inQuotes && next === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        values.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    values.push(current);
    return Object.fromEntries(headers.map((header, idx) => [header, values[idx] ?? ''])) as FieldRow;
  });
}

function summarizeProblem(row: FieldRow): { priority_band: 'P0' | 'P1' | 'P2'; problem_summary: string; required_fix: string } {
  switch (row.production_status) {
    case 'CARRIED':
      return {
        priority_band: 'P0',
        problem_summary: 'Field is present in runtime input but has no meaningful downstream consumer.',
        required_fix: row.todo || 'Add a real consumer or remove it from the runtime contract.',
      };
    case 'DEAD':
      return {
        priority_band: 'P0',
        problem_summary: 'Field is visible in state/trace but has no runtime semantic effect.',
        required_fix: row.todo || 'Add a real consumer in planner/reply/state settlement or remove it.',
      };
    case 'DEAD_EXPOSED':
      return {
        priority_band: 'P0',
        problem_summary: 'Field leaks into prompt/trace but is not an intentional semantic consumer.',
        required_fix: row.todo || 'Either wire a deliberate consumer or remove it from the live contract.',
      };
    case 'PROMPT_VISIBLE_EXECUTION_LIGHT':
      return {
        priority_band: 'P1',
        problem_summary: 'Field is prompt-visible but still lacks strong execution/planner semantics.',
        required_fix: row.todo || 'Promote from documentary prompt hint to real semantic consumer.',
      };
    case 'PROMPT_VISIBLE_NO_MAIN_CONSUMER':
      return {
        priority_band: 'P1',
        problem_summary: 'Field is read and exposed, but the main production reply path still does not consume it strongly.',
        required_fix: row.todo || 'Wire into primary planner/reply/delivery logic.',
      };
    case 'PROMPT_VISIBLE_PARTIAL_EVOLUTION':
      return {
        priority_band: 'P1',
        problem_summary: 'Field evolves partially, but the full production lifecycle is incomplete.',
        required_fix: row.todo || 'Complete the primary state lifecycle so the field has stable semantic effect.',
      };
    case 'AUTHORING_METADATA_ONLY':
      return {
        priority_band: 'P1',
        problem_summary: 'Field is valid metadata, but not a direct runtime consumer under the current product goal.',
        required_fix: row.todo || 'Decide whether to exclude it from Goal 1 or add a real runtime consumer.',
      };
    case 'SIDE':
      return {
        priority_band: 'P2',
        problem_summary: 'Field affects side channels or secondary paths, not the main chat semantic path.',
        required_fix: row.todo || 'Either accept as side-only or promote into main-chat semantics.',
      };
    case 'PROMPT_VISIBLE_STATEFUL':
      return {
        priority_band: 'P2',
        problem_summary: 'Field is stateful and prompt-visible, but not yet a first-class structured semantic input.',
        required_fix: row.todo || 'Promote from prose/state hint to stronger planner/reply semantics.',
      };
    case 'PROMPT_VISIBLE':
      return {
        priority_band: 'P2',
        problem_summary: 'Field is prompt-visible but still weaker than a fully integrated runtime consumer.',
        required_fix: row.todo || 'Confirm whether prompt-only influence is sufficient or strengthen semantics.',
      };
    case 'PROMPT_VISIBLE_AUDIT_ONLY':
      return {
        priority_band: 'P2',
        problem_summary: 'Field is computed and surfaced but currently behaves as audit-only.',
        required_fix: row.todo || 'Add a planner/runtime consumer or formally downgrade it from the live contract.',
      };
    default:
      return {
        priority_band: 'P2',
        problem_summary: 'Non-LIVE field requires semantic review.',
        required_fix: row.todo || 'Review consumer chain and strengthen or remove.',
      };
  }
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]!);
  const body = rows.map((row) =>
    headers.map((header) => csvEscape(String(row[header] ?? ''))).join(','),
  );
  return [headers.join(','), ...body].join('\n') + '\n';
}

function toMarkdownCanonical(rows: FieldRow[]): string {
  const header = [
    '# Goal 1 Canonical Matrix',
    '',
    `Generated at: ${new Date().toISOString()}`,
    '',
    '| Layer | Field | Production Status | Actions | Verified By | Notes | TODO |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  const body = rows.map((row) =>
    `| ${row.layer} | ${row.field} | ${row.production_status} | ${row.actions} | ${row.verified_by} | ${row.notes || '—'} | ${row.todo || '—'} |`,
  );
  return [...header, ...body, ''].join('\n');
}

function toMarkdownProblems(rows: ProblemRow[]): string {
  const header = [
    '# Goal 1 Non-LIVE Problem Table',
    '',
    `Generated at: ${new Date().toISOString()}`,
    '',
    '| Priority | Field | Production Status | Problem Summary | Required Fix | Evidence |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  const body = rows.map((row) =>
    `| ${row.priority_band} | ${row.field} | ${row.production_status} | ${row.problem_summary} | ${row.required_fix || '—'} | ${row.verified_by} |`,
  );
  return [...header, ...body, ''].join('\n');
}

function main() {
  const cwd = process.cwd();
  const sourcePath = path.join(cwd, 'reports/full-path-field-utilization-2026-04-01.csv');
  const source = fs.readFileSync(sourcePath, 'utf8');
  const canonicalRows = parseCsv(source);
  const problemRows: ProblemRow[] = canonicalRows
    .filter((row) => row.production_status !== 'LIVE')
    .map((row) => ({
      ...row,
      ...summarizeProblem(row),
    }));

  const canonicalJsonPath = path.join(cwd, 'reports/goal1-51-field-canonical-matrix-2026-04-01.json');
  const canonicalCsvPath = path.join(cwd, 'reports/goal1-51-field-canonical-matrix-2026-04-01.csv');
  const canonicalMdPath = path.join(cwd, 'reports/goal1-51-field-canonical-matrix-2026-04-01.md');

  const problemsJsonPath = path.join(cwd, 'reports/goal1-29-non-live-problem-table-2026-04-01.json');
  const problemsCsvPath = path.join(cwd, 'reports/goal1-29-non-live-problem-table-2026-04-01.csv');
  const problemsMdPath = path.join(cwd, 'reports/goal1-29-non-live-problem-table-2026-04-01.md');

  const canonicalPayload = {
    generated_at: new Date().toISOString(),
    total_fields: canonicalRows.length,
    rows: canonicalRows,
  };
  const problemsPayload = {
    generated_at: new Date().toISOString(),
    total_non_live_fields: problemRows.length,
    rows: problemRows,
  };

  fs.writeFileSync(canonicalJsonPath, JSON.stringify(canonicalPayload, null, 2));
  fs.writeFileSync(canonicalCsvPath, toCsv(canonicalRows));
  fs.writeFileSync(canonicalMdPath, toMarkdownCanonical(canonicalRows));

  fs.writeFileSync(problemsJsonPath, JSON.stringify(problemsPayload, null, 2));
  fs.writeFileSync(problemsCsvPath, toCsv(problemRows));
  fs.writeFileSync(problemsMdPath, toMarkdownProblems(problemRows));

  console.log(JSON.stringify({
    canonical: {
      json: canonicalJsonPath,
      csv: canonicalCsvPath,
      md: canonicalMdPath,
      total_fields: canonicalRows.length,
    },
    problems: {
      json: problemsJsonPath,
      csv: problemsCsvPath,
      md: problemsMdPath,
      total_non_live_fields: problemRows.length,
    },
  }, null, 2));
}

main();

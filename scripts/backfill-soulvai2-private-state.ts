import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import {
  normalizeJsonbBackfillValue,
  parseSyntheticPrivateScope,
  planSyntheticScopeRows,
} from '../src/storage/pg/private-state-cutover.js';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

export {
  parseSyntheticPrivateScope,
  planSyntheticScopeRows,
};

function hasDryRunFlag(argv: string[]): boolean {
  return argv.includes('--dry-run');
}

async function backfillStructuredTable(client: Client, input: {
  schema: string;
  sourceTable: string;
  targetTable: string;
  valueColumns: string[];
  dryRun: boolean;
}): Promise<{ copied: number; skipped: number }> {
  const result = await client.query<Record<string, unknown>>(
    `SELECT * FROM ${qualifiedTable(input.schema, input.sourceTable)}`,
  );
  const plan = planSyntheticScopeRows(
    result.rows.map((row) => ({
      ...row,
      workspace_key: String(row.workspace_key ?? ''),
    })),
  );

  if (!input.dryRun) {
    for (const row of plan.parsed) {
      const columns = ['workspace_key', 'user_id', ...input.valueColumns];
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
      const rowRecord = row as Record<string, unknown>;
      const values = [
        row.workspace_key,
        row.user_id,
        ...input.valueColumns.map((column) => normalizeJsonbBackfillValue(rowRecord[column])),
      ];
      await client.query(
        `INSERT INTO ${qualifiedTable(input.schema, input.targetTable)} (${columns.join(', ')})
         VALUES (${placeholders})
         ON CONFLICT DO NOTHING`,
        values,
      );
    }
  }

  return {
    copied: plan.parsed.length,
    skipped: plan.skipped.length,
  };
}

async function backfillGoalUserState(
  client: Client,
  schema: string,
  dryRun: boolean,
): Promise<number> {
  const result = await client.query<{ workspace_key: string; state: { users?: Record<string, unknown> } }>(
    `SELECT workspace_key, state FROM ${qualifiedTable(schema, 'alan_goal_state')}`,
  );
  let copied = 0;
  for (const row of result.rows) {
    const users = row.state?.users ?? {};
    for (const [userId, userState] of Object.entries(users)) {
      if (!dryRun) {
        await client.query(
          `INSERT INTO ${qualifiedTable(schema, 'alan_goal_user_state')} (workspace_key, user_id, state, updated_at)
           VALUES ($1, $2, $3::jsonb, NOW())
           ON CONFLICT (workspace_key, user_id)
           DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
          [row.workspace_key, userId, JSON.stringify(userState)],
        );
      }
      copied += 1;
    }
  }
  return copied;
}

export async function backfillSoulvai2PrivateState(
  client: Client,
  schema: string,
  dryRun = false,
): Promise<Record<string, number | boolean>> {
  const factSummary = await backfillStructuredTable(client, {
    schema,
    sourceTable: 'alan_memory_facts',
    targetTable: 'alan_private_memory_facts',
    valueColumns: ['id', 'key', 'value', 'confidence', 'source', 'updated_at', 'expires_at', 'row_updated_at'],
    dryRun,
  });
  const episodeSummary = await backfillStructuredTable(client, {
    schema,
    sourceTable: 'alan_memory_episodes',
    targetTable: 'alan_private_memory_episodes',
    valueColumns: ['id', 'summary', 'salience', 'tags', 'created_at', 'last_recalled_at', 'source', 'row_updated_at'],
    dryRun,
  });
  const affectiveSummary = await backfillStructuredTable(client, {
    schema,
    sourceTable: 'alan_memory_affective_traces',
    targetTable: 'alan_private_memory_affective_traces',
    valueColumns: ['id', 'emotion', 'valence', 'intensity', 'summary', 'created_at', 'source', 'row_updated_at'],
    dryRun,
  });
  const commitmentSummary = await backfillStructuredTable(client, {
    schema,
    sourceTable: 'alan_memory_commitments',
    targetTable: 'alan_private_memory_commitments',
    valueColumns: ['id', 'content', 'due_at', 'status', 'created_at', 'completed_at', 'source', 'last_reminded_at', 'row_updated_at'],
    dryRun,
  });

  const faultRows = await client.query<Record<string, unknown>>(
    `SELECT workspace_key, state FROM ${qualifiedTable(schema, 'alan_fault_injection_state')}`,
  );
  const faultPlan = planSyntheticScopeRows(
    faultRows.rows.map((row) => ({
      workspace_key: String(row.workspace_key ?? ''),
      state: row.state,
    })),
  );
  if (!dryRun) {
    for (const row of faultPlan.parsed) {
      await client.query(
        `INSERT INTO ${qualifiedTable(schema, 'alan_private_fault_state')} (workspace_key, user_id, state, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (workspace_key, user_id)
         DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
        [row.workspace_key, row.user_id, JSON.stringify(row.state)],
      );
    }
  }

  const goalUserRows = await backfillGoalUserState(client, schema, dryRun);

  return {
    dryRun,
    copied_private_memory_facts: factSummary.copied,
    copied_private_memory_episodes: episodeSummary.copied,
    copied_private_memory_affective_traces: affectiveSummary.copied,
    copied_private_memory_commitments: commitmentSummary.copied,
    copied_private_fault_state: faultPlan.parsed.length,
    copied_goal_user_state: goalUserRows,
    skipped_shared_memory_facts: factSummary.skipped,
    skipped_shared_memory_episodes: episodeSummary.skipped,
    skipped_shared_memory_affective_traces: affectiveSummary.skipped,
    skipped_shared_memory_commitments: commitmentSummary.skipped,
    skipped_shared_fault_state: faultPlan.skipped.length,
  };
}

async function main() {
  const dryRun = hasDryRunFlag(process.argv.slice(2));
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const summary = await backfillSoulvai2PrivateState(client, schema, dryRun);
    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      schema,
      summary,
    }, null, 2));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}

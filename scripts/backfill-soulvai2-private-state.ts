import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import {
  normalizeJsonbBackfillValue,
  parseSyntheticPrivateScope,
  planSyntheticScopeRows,
  selectCollectiveSnapshotSeedWorkspaces,
} from '../src/storage/pg/private-state-cutover';
import { qualifySoulvai2DirectTable } from '../src/storage/pg/soulvai2-direct-schema.js';
import { resolveSoulvai2PgUrl } from '../src/testing/local-regression-context.js';

export {
  parseSyntheticPrivateScope,
  planSyntheticScopeRows,
};

async function backfillStructuredTable(client: Client, input: {
  sourceTable: string;
  targetTable: string;
  valueColumns: string[];
  jsonColumns?: string[];
}): Promise<{ copied: number; skipped: number }> {
  const result = await client.query<Record<string, unknown>>(
    `SELECT *
     FROM ${qualifySoulvai2DirectTable(input.sourceTable)}`,
  );
  const plan = planSyntheticScopeRows(
    result.rows.map((row) => ({
      ...row,
      workspace_key: String(row.workspace_key ?? ''),
    })),
  );

  for (const row of plan.parsed) {
    const columns = ['workspace_key', 'user_id', ...input.valueColumns];
    const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
    const rowRecord = row as Record<string, unknown>;
    const values = [
      row.workspace_key,
      row.user_id,
      ...input.valueColumns.map((column) => (
        input.jsonColumns?.includes(column)
          ? normalizeJsonbBackfillValue(rowRecord[column])
          : rowRecord[column]
      )),
    ];
    await client.query(
      `INSERT INTO ${qualifySoulvai2DirectTable(input.targetTable)} (${columns.join(', ')})
       VALUES (${placeholders})
       ON CONFLICT DO NOTHING`,
      values,
    );
  }

  return {
    copied: plan.parsed.length,
    skipped: plan.skipped.length,
  };
}

async function backfillGoalUserState(client: Client): Promise<number> {
  const result = await client.query<{ workspace_key: string; state: { users?: Record<string, unknown> } }>(
    `SELECT workspace_key, state
     FROM ${qualifySoulvai2DirectTable('alan_goal_state')}`,
  );
  let copied = 0;
  for (const row of result.rows) {
    const users = row.state?.users ?? {};
    for (const [userId, userState] of Object.entries(users)) {
      await client.query(
        `INSERT INTO ${qualifySoulvai2DirectTable('alan_goal_user_state')} (workspace_key, user_id, state, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (workspace_key, user_id)
         DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
        [row.workspace_key, userId, JSON.stringify(userState)],
      );
      copied += 1;
    }
  }
  return copied;
}

async function seedCollectiveSnapshots(client: Client): Promise<number> {
  const result = await client.query<{ workspace_key: string }>(
    `SELECT DISTINCT a.workspace_key
     FROM ${qualifySoulvai2DirectTable('vibe_agent')} a
     JOIN ${qualifySoulvai2DirectTable('alan_profile')} p
       ON p.workspace_key = a.workspace_key
     WHERE a.status = 'active'
       AND a.workspace_key IS NOT NULL
       AND p.identity IS NOT NULL
       AND p.soul IS NOT NULL
       AND p.card_data IS NOT NULL`,
  );

  let seeded = 0;
  for (const workspaceKey of selectCollectiveSnapshotSeedWorkspaces(result.rows)) {
    const insert = await client.query(
      `INSERT INTO ${qualifySoulvai2DirectTable('alan_collective_snapshot')} (workspace_key, snapshot, version, updated_at)
       VALUES ($1, '{}'::jsonb, 1, NOW())
       ON CONFLICT (workspace_key) DO NOTHING`,
      [workspaceKey],
    );
    if ((insert.rowCount ?? 0) > 0) {
      seeded += 1;
    }
  }

  return seeded;
}

export async function backfillSoulvai2PrivateState(client: Client): Promise<Record<string, number>> {
  const factSummary = await backfillStructuredTable(client, {
    sourceTable: 'alan_memory_facts',
    targetTable: 'alan_private_memory_facts',
    valueColumns: ['id', 'key', 'value', 'confidence', 'source', 'updated_at', 'expires_at', 'row_updated_at'],
  });
  const episodeSummary = await backfillStructuredTable(client, {
    sourceTable: 'alan_memory_episodes',
    targetTable: 'alan_private_memory_episodes',
    valueColumns: ['id', 'summary', 'salience', 'tags', 'created_at', 'last_recalled_at', 'source', 'row_updated_at'],
    jsonColumns: ['tags'],
  });
  const affectiveSummary = await backfillStructuredTable(client, {
    sourceTable: 'alan_memory_affective_traces',
    targetTable: 'alan_private_memory_affective_traces',
    valueColumns: ['id', 'emotion', 'valence', 'intensity', 'summary', 'created_at', 'source', 'row_updated_at'],
  });
  const commitmentSummary = await backfillStructuredTable(client, {
    sourceTable: 'alan_memory_commitments',
    targetTable: 'alan_private_memory_commitments',
    valueColumns: ['id', 'content', 'due_at', 'status', 'created_at', 'completed_at', 'source', 'last_reminded_at', 'row_updated_at'],
  });

  const faultRows = await client.query<Record<string, unknown>>(
    `SELECT workspace_key, state FROM ${qualifySoulvai2DirectTable('alan_fault_injection_state')}`,
  );
  const faultPlan = planSyntheticScopeRows(
    faultRows.rows.map((row) => ({
      workspace_key: String(row.workspace_key ?? ''),
      state: row.state,
    })),
  );
  for (const row of faultPlan.parsed) {
    await client.query(
      `INSERT INTO ${qualifySoulvai2DirectTable('alan_private_fault_state')} (workspace_key, user_id, state, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (workspace_key, user_id)
       DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [row.workspace_key, row.user_id, JSON.stringify(row.state)],
    );
  }

  const goalUserRows = await backfillGoalUserState(client);
  const collectiveSnapshotsSeeded = await seedCollectiveSnapshots(client);

  return {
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
    seeded_collective_snapshot: collectiveSnapshotsSeeded,
  };
}

async function main() {
  const client = new Client({ connectionString: resolveSoulvai2PgUrl() });
  await client.connect();
  try {
    const summary = await backfillSoulvai2PrivateState(client);
    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      summary,
    }, null, 2));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}

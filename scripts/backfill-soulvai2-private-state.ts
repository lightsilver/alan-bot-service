import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

export function parseSyntheticPrivateScope(rawWorkspaceKey: string): {
  workspace_key: string;
  user_id: string;
} | null {
  const marker = '::user:';
  const index = rawWorkspaceKey.indexOf(marker);
  if (index === -1) return null;
  const workspace_key = rawWorkspaceKey.slice(0, index);
  const encodedUserId = rawWorkspaceKey.slice(index + marker.length);
  if (!workspace_key || !encodedUserId) return null;
  return {
    workspace_key,
    user_id: decodeURIComponent(encodedUserId),
  };
}

export function planSyntheticScopeRows<T extends { workspace_key: string }>(rows: T[]): {
  parsed: Array<Omit<T, 'workspace_key'> & { workspace_key: string; user_id: string }>;
  skipped: T[];
} {
  const parsed: Array<Omit<T, 'workspace_key'> & { workspace_key: string; user_id: string }> = [];
  const skipped: T[] = [];

  for (const row of rows) {
    const scope = parseSyntheticPrivateScope(row.workspace_key);
    if (!scope) {
      skipped.push(row);
      continue;
    }
    parsed.push({
      ...row,
      ...scope,
    });
  }

  return { parsed, skipped };
}

function requirePgUrl(): string {
  const url = process.env.CLAWTI_PG_URL?.trim()
    || process.env.ALAN_PG_URL?.trim()
    || process.env.SOULVAI_PG_URL?.trim();
  if (!url) {
    throw new Error('Missing CLAWTI_PG_URL/ALAN_PG_URL/SOULVAI_PG_URL');
  }
  return url;
}

async function backfillStructuredTable(client: Client, input: {
  sourceTable: string;
  targetTable: string;
  valueColumns: string[];
}): Promise<{ copied: number; skipped: number }> {
  const result = await client.query<Record<string, unknown>>(
    `SELECT *
     FROM clawti.${input.sourceTable}`,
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
    const values = [
      row.workspace_key,
      row.user_id,
      ...input.valueColumns.map((column) => row[column]),
    ];
    await client.query(
      `INSERT INTO clawti.${input.targetTable} (${columns.join(', ')})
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
     FROM clawti.alan_goal_state`,
  );
  let copied = 0;
  for (const row of result.rows) {
    const users = row.state?.users ?? {};
    for (const [userId, userState] of Object.entries(users)) {
      await client.query(
        `INSERT INTO clawti.alan_goal_user_state (workspace_key, user_id, state, updated_at)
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
    'SELECT workspace_key, state FROM clawti.alan_fault_injection_state',
  );
  const faultPlan = planSyntheticScopeRows(
    faultRows.rows.map((row) => ({
      workspace_key: String(row.workspace_key ?? ''),
      state: row.state,
    })),
  );
  for (const row of faultPlan.parsed) {
    await client.query(
      `INSERT INTO clawti.alan_private_fault_state (workspace_key, user_id, state, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (workspace_key, user_id)
       DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [row.workspace_key, row.user_id, JSON.stringify(row.state)],
    );
  }

  const goalUserRows = await backfillGoalUserState(client);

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
  };
}

async function main() {
  const client = new Client({ connectionString: requirePgUrl() });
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

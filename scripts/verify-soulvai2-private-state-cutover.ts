import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

export function buildPrivateStateVerificationReport(input: {
  tableCounts: Record<string, number>;
  collectiveSnapshotCount: number;
}) {
  return {
    tableCounts: input.tableCounts,
    collectiveSnapshotCount: input.collectiveSnapshotCount,
    collectiveSnapshotAvailable: input.collectiveSnapshotCount > 0,
  };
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

async function countRows(client: Client, table: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM clawti.${table}`,
  );
  return Number(result.rows[0]?.count ?? 0) || 0;
}

export async function verifySoulvai2PrivateStateCutover(client: Client) {
  const tableCounts = {
    alan_private_memory_facts: await countRows(client, 'alan_private_memory_facts'),
    alan_private_memory_episodes: await countRows(client, 'alan_private_memory_episodes'),
    alan_private_memory_affective_traces: await countRows(client, 'alan_private_memory_affective_traces'),
    alan_private_memory_commitments: await countRows(client, 'alan_private_memory_commitments'),
    alan_private_fault_state: await countRows(client, 'alan_private_fault_state'),
    alan_goal_user_state: await countRows(client, 'alan_goal_user_state'),
    alan_proactive_user_runtime: await countRows(client, 'alan_proactive_user_runtime'),
    alan_proactive_user_messages: await countRows(client, 'alan_proactive_user_messages'),
  };
  const collectiveSnapshotCount = await countRows(client, 'alan_collective_snapshot');
  return buildPrivateStateVerificationReport({
    tableCounts,
    collectiveSnapshotCount,
  });
}

async function main() {
  const client = new Client({ connectionString: requirePgUrl() });
  await client.connect();
  try {
    const report = await verifySoulvai2PrivateStateCutover(client);
    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      report,
    }, null, 2));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}

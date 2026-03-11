import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { buildPrivateStateVerificationReport } from '../src/storage/pg/private-state-cutover';
import { qualifySoulvai2DirectTable } from '../src/storage/pg/soulvai2-direct-schema.js';
import { resolveSoulvai2PgUrl } from '../src/testing/local-regression-context.js';

export { buildPrivateStateVerificationReport };

async function countRows(client: Client, table: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ${qualifySoulvai2DirectTable(table)}`,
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
  const client = new Client({ connectionString: resolveSoulvai2PgUrl() });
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

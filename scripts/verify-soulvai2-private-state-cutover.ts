import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { buildPrivateStateVerificationReport } from '../src/storage/pg/private-state-cutover.js';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

export { buildPrivateStateVerificationReport };

async function countRows(client: Client, schema: string, table: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ${qualifiedTable(schema, table)}`,
  );
  return Number(result.rows[0]?.count ?? 0) || 0;
}

export async function verifySoulvai2PrivateStateCutover(
  client: Client,
  schema: string,
) {
  const tableCounts = {
    alan_private_memory_facts: await countRows(client, schema, 'alan_private_memory_facts'),
    alan_private_memory_episodes: await countRows(client, schema, 'alan_private_memory_episodes'),
    alan_private_memory_affective_traces: await countRows(client, schema, 'alan_private_memory_affective_traces'),
    alan_private_memory_commitments: await countRows(client, schema, 'alan_private_memory_commitments'),
    alan_private_fault_state: await countRows(client, schema, 'alan_private_fault_state'),
    alan_goal_user_state: await countRows(client, schema, 'alan_goal_user_state'),
    alan_proactive_user_runtime: await countRows(client, schema, 'alan_proactive_user_runtime'),
    alan_proactive_user_messages: await countRows(client, schema, 'alan_proactive_user_messages'),
    alan_private_emotion: await countRows(client, schema, 'alan_private_emotion'),
    alan_behavior_state: await countRows(client, schema, 'alan_behavior_state'),
  };
  const collectiveSnapshotCount = await countRows(client, schema, 'alan_collective_snapshot');
  return buildPrivateStateVerificationReport({
    tableCounts,
    collectiveSnapshotCount,
  });
}

async function main() {
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const report = await verifySoulvai2PrivateStateCutover(client, schema);
    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      schema,
      report,
    }, null, 2));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}

import { Client } from 'pg';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

interface MissingSnapshotRow {
  agent_id: string;
  workspace_key: string;
  mode: string | null;
  card_source: string | null;
  is_public: boolean | null;
  character_name: string | null;
}

function parseArgs(argv: string[]) {
  let latest = 100;
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg.startsWith('--latest=')) {
      const parsed = Number.parseInt(arg.slice('--latest='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        latest = parsed;
      }
    }
  }

  return { latest, dryRun };
}

async function queryMissingSnapshots(
  client: Client,
  schema: string,
  latest: number,
): Promise<MissingSnapshotRow[]> {
  const result = await client.query<MissingSnapshotRow>(
    `
      select
        a.id as agent_id,
        a.workspace_key,
        a.mode,
        a.card_source,
        a.is_public,
        p.card_data->>'character_name' as character_name
      from ${qualifiedTable(schema, 'vibe_agent')} a
      join ${qualifiedTable(schema, 'alan_profile')} p
        on p.workspace_key = a.workspace_key
      left join ${qualifiedTable(schema, 'alan_collective_snapshot')} s
        on s.workspace_key = a.workspace_key
      where a.status = 'active'
        and a.workspace_key is not null
        and p.card_data is not null
        and p.identity is not null
        and p.soul is not null
        and s.workspace_key is null
      order by a.updated_at desc
      limit $1
    `,
    [latest],
  );
  return result.rows;
}

async function insertSnapshot(
  client: Client,
  schema: string,
  workspaceKey: string,
) {
  const snapshot = {
    seeded_by: 'backfill-soulvai2-collective-snapshots',
    seeded_at: new Date().toISOString(),
    summary: null,
    shared_milestones: [],
  };

  await client.query(
    `
      insert into ${qualifiedTable(schema, 'alan_collective_snapshot')} (
        workspace_key,
        snapshot,
        version,
        updated_at
      ) values (
        $1,
        $2::jsonb,
        1,
        now()
      )
      on conflict (workspace_key)
      do nothing
    `,
    [workspaceKey, JSON.stringify(snapshot)],
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const missing = await queryMissingSnapshots(client, schema, args.latest);
    const payload: Record<string, unknown> = {
      checked_at: new Date().toISOString(),
      schema,
      dry_run: args.dryRun,
      missing_count: missing.length,
      rows: missing,
    };

    if (!args.dryRun) {
      for (const row of missing) {
        await insertSnapshot(client, schema, row.workspace_key);
      }
      payload.backfilled_count = missing.length;
    }

    console.log(JSON.stringify(payload, null, 2));
  } finally {
    await client.end();
  }
}

await main();

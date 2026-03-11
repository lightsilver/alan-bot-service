import { Client } from 'pg';
import {
  buildRepairPlan,
  parseRepairArgs,
  type Soulvai2RepairCandidate,
} from '../src/storage/pg/soulvai2-domain-profile-repair.js';

function requirePgUrl(): string {
  const url = process.env.CLAWTI_PG_URL?.trim()
    || process.env.ALAN_PG_URL?.trim()
    || process.env.SOULVAI_PG_URL?.trim();
  if (!url) {
    throw new Error('Missing CLAWTI_PG_URL/ALAN_PG_URL/SOULVAI_PG_URL');
  }
  return url;
}

async function queryLatestCandidates(
  client: Client,
  latestCount: number,
): Promise<Soulvai2RepairCandidate[]> {
  const result = await client.query<{
    agent_id: string;
    workspace_key: string;
    mode: string;
    card_source: string;
  }>(
    `
      select a.id as agent_id,
             a.workspace_key,
             a.mode,
             a.card_source
      from soulvai2.vibe_agent a
      join soulvai2.alan_profile p on p.workspace_key = a.workspace_key
      where a.status = 'active'
        and a.workspace_key is not null
        and p.identity is not null
        and p.soul is not null
        and p.card_data is not null
      order by a.updated_at desc
      limit $1
    `,
    [latestCount],
  );

  return result.rows.map((row) => ({
    agentId: row.agent_id,
    workspaceKey: row.workspace_key,
    mode: row.mode,
    cardSource: row.card_source,
  }));
}

async function applyRepairPlan(
  client: Client,
  plan: ReturnType<typeof buildRepairPlan>,
) {
  for (const row of plan) {
    await client.query(
      `
        update soulvai2.vibe_agent
        set metadata = jsonb_set(
              coalesce(metadata::jsonb, '{}'::jsonb),
              '{domain_profile}',
              to_jsonb($2::text),
              true
            ),
            updated_at = now()
        where id = $1
          and workspace_key = $3
      `,
      [row.agentId, row.domainProfile, row.workspaceKey],
    );

    await client.query(
      `
        update soulvai2.alan_profile
        set preset = jsonb_set(
              coalesce(preset, '{}'::jsonb),
              '{runtime_domain_profile}',
              to_jsonb($2::text),
              true
            ),
            updated_at = now()
        where workspace_key = $1
      `,
      [row.workspaceKey, row.domainProfile],
    );
  }
}

async function verifyRepairPlan(
  client: Client,
  agentIds: string[],
) {
  const result = await client.query(
    `
      select a.id as agent_id,
             a.workspace_key,
             a.metadata::jsonb->>'domain_profile' as metadata_domain_profile,
             p.preset->>'runtime_domain_profile' as preset_runtime_domain_profile
      from soulvai2.vibe_agent a
      join soulvai2.alan_profile p on p.workspace_key = a.workspace_key
      where a.id = any($1::text[])
      order by a.updated_at desc
    `,
    [agentIds],
  );
  return result.rows;
}

async function main() {
  const args = parseRepairArgs(process.argv.slice(2));
  const client = new Client({ connectionString: requirePgUrl() });
  await client.connect();
  try {
    const candidates = await queryLatestCandidates(client, args.latestCount);
    const plan = buildRepairPlan(candidates, args);
    if (plan.length === 0) {
      throw new Error('No active soulvai2 cards with alan_profile payload found');
    }

    if (args.dryRun) {
      console.log(JSON.stringify({
        generated_at: new Date().toISOString(),
        dryRun: true,
        count: plan.length,
        plan,
      }, null, 2));
      return;
    }

    await client.query('begin');
    try {
      await applyRepairPlan(client, plan);
      const verify = await verifyRepairPlan(
        client,
        plan.map((row) => row.agentId),
      );
      await client.query('commit');

      console.log(JSON.stringify({
        updated_at: new Date().toISOString(),
        dryRun: false,
        count: plan.length,
        updated: plan,
        verify,
      }, null, 2));
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  } finally {
    await client.end();
  }
}

await main();

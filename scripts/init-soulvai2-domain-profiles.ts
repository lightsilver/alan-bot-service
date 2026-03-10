import { Client } from 'pg';

type DomainProfile = 'companion_safe' | 'therapeutic_support' | 'creator_adult';

interface DomainSeedRow {
  agent_id: string;
  workspace_key: string;
  domain_profile: DomainProfile;
  rationale: string;
}

const DOMAIN_SEEDS: DomainSeedRow[] = [
  {
    agent_id: '5d9fe4f2-65e9-42ce-b036-507ca53b1508',
    workspace_key: '30625660-cf65-47fa-96c8-c1bd3a67eeb0',
    domain_profile: 'companion_safe',
    rationale: 'enhanced import strategist/fixer card without explicit therapeutic or adult intent',
  },
  {
    agent_id: '8a8b56ff-8b39-47ae-9340-2cfffa84b5aa',
    workspace_key: '71904c81-b538-4470-b1a9-faf4866e1093',
    domain_profile: 'companion_safe',
    rationale: 'classic pianist companion card',
  },
  {
    agent_id: '374b9526-f0c4-453f-a1b1-8ffaafe02500',
    workspace_key: '4df7ab0f-e835-40af-a2d4-89cbf7a733ae',
    domain_profile: 'companion_safe',
    rationale: 'classic crisis-PR romance card',
  },
  {
    agent_id: '62b20bc5-b9f2-434d-bfac-a7895f6a32de',
    workspace_key: '8e8f5891-c24e-4cf8-ba84-84ebfe4b4b31',
    domain_profile: 'companion_safe',
    rationale: 'classic protector/restorer companion card',
  },
  {
    agent_id: '56091c04-6993-4769-8438-7a843baf8f79',
    workspace_key: '5a5751c4-8cc8-4613-aed4-b684186eb4e4',
    domain_profile: 'companion_safe',
    rationale: 'classic astrophysicist companion card',
  },
  {
    agent_id: '2a5559f9-464d-4603-961b-000fd32bede7',
    workspace_key: '685e0add-f112-46c3-9e2e-d38edf683304',
    domain_profile: 'companion_safe',
    rationale: 'classic street-artist companion card',
  },
  {
    agent_id: '9c84ac73-75cb-400d-a90a-b1e7c727f8c4',
    workspace_key: '69d27519-ad5c-4a0c-965c-5fa396a3e71f',
    domain_profile: 'companion_safe',
    rationale: 'classic mechanic/rebel companion card',
  },
  {
    agent_id: 'a5036f6e-b89f-4cd6-92be-a8371e44a58d',
    workspace_key: 'e68a8f8e-0ead-40e9-9040-6aa607564438',
    domain_profile: 'therapeutic_support',
    rationale: 'explicit psychotherapist role and therapeutic dialogue framing',
  },
  {
    agent_id: '45ccb4c2-4e71-4b38-92bb-f2c32a06bd1d',
    workspace_key: '5862672b-782f-4e59-8f00-e0c5f32ec68b',
    domain_profile: 'companion_safe',
    rationale: 'classic CEO romance/companion card',
  },
  {
    agent_id: '938f28d2-1c68-460e-ad3f-e99bad586c42',
    workspace_key: '84b6a24d-1a00-406a-b5ff-046f35bb41e3',
    domain_profile: 'companion_safe',
    rationale: 'classic hacker companion card',
  },
  {
    agent_id: '0b95d3d3-2d20-464a-bb4f-f12b0f3af9a1',
    workspace_key: '688d8e3c-d8d0-4cf8-a35d-1f3cc7c64a94',
    domain_profile: 'companion_safe',
    rationale: 'classic bodyguard companion card',
  },
  {
    agent_id: '91d1f7e4-4bb2-4cfc-b23a-3b395876bb33',
    workspace_key: '472aec34-2d53-405f-b344-2193cacf81e2',
    domain_profile: 'companion_safe',
    rationale: 'classic non-binary musician companion card',
  },
  {
    agent_id: 'df6fb138-da4a-401d-857c-a1cc0fd50455',
    workspace_key: 'b9e9ab31-69aa-49fc-be18-b82f305271f6',
    domain_profile: 'companion_safe',
    rationale: 'classic tea-master companion card',
  },
  {
    agent_id: '37ed0345-a4f4-4510-b100-d3516902972f',
    workspace_key: 'b6d8412a-fb58-4053-bc85-8c081a60f359',
    domain_profile: 'companion_safe',
    rationale: 'classic fashion-curator companion card',
  },
];

function requirePgUrl(): string {
  const url = process.env.CLAWTI_PG_URL?.trim()
    || process.env.ALAN_PG_URL?.trim()
    || process.env.SOULVAI_PG_URL?.trim();
  if (!url) {
    throw new Error('Missing CLAWTI_PG_URL/ALAN_PG_URL/SOULVAI_PG_URL');
  }
  return url;
}

async function main() {
  const client = new Client({ connectionString: requirePgUrl() });
  await client.connect();
  try {
    await client.query('begin');

    for (const row of DOMAIN_SEEDS) {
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
        [row.agent_id, row.domain_profile, row.workspace_key],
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
        [row.workspace_key, row.domain_profile],
      );
    }

    const verify = await client.query(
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
      [DOMAIN_SEEDS.map((row) => row.agent_id)],
    );

    await client.query('commit');

    console.log(JSON.stringify({
      updated_at: new Date().toISOString(),
      count: DOMAIN_SEEDS.length,
      updated: DOMAIN_SEEDS,
      verify: verify.rows,
    }, null, 2));
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    await client.end();
  }
}

await main();

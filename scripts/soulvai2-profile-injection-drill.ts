import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { prepareClawtiCardData } from '../src/storage/pg/clawti-card-data-pg.js';

interface CandidateRow {
  agent_id: string;
  workspace_key: string;
  mode: string;
  card_source: string;
  user_id: string;
  email: string;
  identity_len: string | number;
  soul_len: string | number;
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

async function pickCandidate(client: Client, preferredMode?: string, preferredCardSource?: string) {
  const clauses: string[] = [
    `a.status = 'active'`,
    `a.workspace_key is not null`,
    `p.identity is not null`,
    `p.soul is not null`,
    `p.card_data is not null`,
  ];
  const params: string[] = [];
  if (preferredMode) {
    params.push(preferredMode);
    clauses.push(`a.mode = $${params.length}`);
  }
  if (preferredCardSource) {
    params.push(preferredCardSource);
    clauses.push(`a.card_source = $${params.length}`);
  }

  const result = await client.query<CandidateRow>(
    `
      select a.id as agent_id,
             a.workspace_key,
             a.mode,
             a.card_source,
             u.id as user_id,
             u.email,
             length(coalesce(p.identity, '')) as identity_len,
             length(coalesce(p.soul, '')) as soul_len
      from soulvai2.vibe_agent a
      join soulvai2."user" u on u.id = a.owner_user_id
      join soulvai2.alan_profile p on p.workspace_key = a.workspace_key
      where ${clauses.join(' and ')}
      order by a.updated_at desc
      limit 1
    `,
    params,
  );
  return result.rows[0] ?? null;
}

async function materializeWorkspace(workspaceKey: string) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'soulvai2-profile-injection-'));
  try {
    const prepared = await prepareClawtiCardData(tempDir, workspaceKey);
    if (!prepared) {
      return {
        preparedNull: true,
      };
    }
    const identity = fs.readFileSync(path.join(tempDir, 'IDENTITY.md'), 'utf-8');
    const soul = fs.readFileSync(path.join(tempDir, 'SOUL.md'), 'utf-8');
    const cardData = JSON.parse(
      fs.readFileSync(path.join(tempDir, 'internal', 'card-data.json'), 'utf-8'),
    ) as Record<string, unknown>;
    const presetPath = path.join(tempDir, 'internal', 'preset.json');

    return {
      preparedNull: false,
      resolvedDomainProfile: prepared.domainProfile ?? null,
      identityPrefix: identity.slice(0, 120),
      soulPrefix: soul.slice(0, 120),
      cardDataKeys: Object.keys(cardData).slice(0, 16),
      characterName: typeof cardData.character_name === 'string' ? cardData.character_name : null,
      presetExists: fs.existsSync(presetPath),
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const client = new Client({ connectionString: requirePgUrl() });
  await client.connect();
  try {
    const enhancedImport = await pickCandidate(client, 'enhanced', 'import');
    const classicSimple = await pickCandidate(client, 'classic', 'simple');
    const fallback = await pickCandidate(client);

    const targets = [enhancedImport, classicSimple].filter(Boolean) as CandidateRow[];
    if (targets.length === 0 && fallback) {
      targets.push(fallback);
    }
    if (targets.length === 0) {
      throw new Error('No active soulvai2 agent with alan_profile payload found');
    }

    const results = [];
    for (const row of targets) {
      results.push({
        agent_id: row.agent_id,
        workspace_key: row.workspace_key,
        mode: row.mode,
        card_source: row.card_source,
        user_id: row.user_id,
        email: row.email,
        identity_len: Number(row.identity_len),
        soul_len: Number(row.soul_len),
        materialized: await materializeWorkspace(row.workspace_key),
      });
    }

    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      results,
    }, null, 2));
  } finally {
    await client.end();
  }
}

await main();

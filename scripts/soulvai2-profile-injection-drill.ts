import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { prepareClawtiCardData } from '../src/storage/pg/clawti-card-data-pg.js';
import {
  parseProfileInjectionDrillArgs,
  selectProfileInjectionTargets,
  type Soulvai2ProfileInjectionCandidate as CandidateRow,
} from '../src/storage/pg/soulvai2-profile-injection-drill.js';
import {
  collectiveSnapshotLeaksRawChatPayload,
  evaluateProfileInjectionGate,
  maybeWriteProfileInjectionReport,
  parseProfileInjectionGateArgs,
} from '../src/storage/pg/soulvai2-profile-injection-gate.js';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

async function queryCandidates(client: Client, schema: string, latestCount: number) {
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
      from ${qualifiedTable(schema, 'vibe_agent')} a
      join ${qualifiedTable(schema, 'user')} u on u.id = a.owner_user_id
      join ${qualifiedTable(schema, 'alan_profile')} p on p.workspace_key = a.workspace_key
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
  return result.rows;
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

async function queryPrivateStateHealth(client: Client, schema: string, workspaceKey: string) {
  const count = async (table: string) => {
    const result = await client.query<{ count: string }>(
      `select count(*)::text as count from ${qualifiedTable(schema, table)} where workspace_key = $1`,
      [workspaceKey],
    );
    return Number(result.rows[0]?.count ?? 0) || 0;
  };

  const user_scoped_counts = {
    alan_private_memory_facts: await count('alan_private_memory_facts'),
    alan_private_memory_episodes: await count('alan_private_memory_episodes'),
    alan_private_memory_affective_traces: await count('alan_private_memory_affective_traces'),
    alan_private_memory_commitments: await count('alan_private_memory_commitments'),
    alan_private_fault_state: await count('alan_private_fault_state'),
    alan_goal_user_state: await count('alan_goal_user_state'),
    alan_proactive_user_runtime: await count('alan_proactive_user_runtime'),
    alan_proactive_user_messages: await count('alan_proactive_user_messages'),
    alan_private_emotion: await count('alan_private_emotion'),
    alan_behavior_state: await count('alan_behavior_state'),
  };

  const shared_scope_leak_count = (
    await Promise.all([
      count('alan_memory_facts'),
      count('alan_memory_episodes'),
      count('alan_memory_affective_traces'),
      count('alan_memory_commitments'),
      count('alan_fault_injection_state'),
    ])
  ).reduce((sum, value) => sum + value, 0);

  return {
    user_scoped_counts,
    shared_scope_leak_count,
  };
}

async function queryCollectiveStateHealth(client: Client, schema: string, workspaceKey: string) {
  const result = await client.query<{ snapshot: unknown }>(
    `select snapshot
     from ${qualifiedTable(schema, 'alan_collective_snapshot')}
     where workspace_key = $1`,
    [workspaceKey],
  );
  const snapshot = result.rows[0]?.snapshot;
  return {
    snapshot_exists: result.rows.length > 0,
    leaks_raw_chat_payload: collectiveSnapshotLeaksRawChatPayload(snapshot),
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseProfileInjectionDrillArgs(argv);
  const gateArgs = parseProfileInjectionGateArgs(argv);
  const gateEnabled = argv.includes('--gate');
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const targets = selectProfileInjectionTargets(
      await queryCandidates(client, schema, args.latestCount),
      args.latestCount,
    );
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
        private_state: await queryPrivateStateHealth(client, schema, row.workspace_key),
        collective_state: await queryCollectiveStateHealth(client, schema, row.workspace_key),
      });
    }

    const payload = {
      checked_at: new Date().toISOString(),
      schema,
      count: targets.length,
      results,
    };
    maybeWriteProfileInjectionReport(gateArgs.reportPath, payload);
    console.log(JSON.stringify(payload, null, 2));
    if (gateEnabled) {
      const verdict = evaluateProfileInjectionGate(payload, gateArgs.latestCount);
      if (!verdict.ok) {
        throw new Error(`soulvai2 profile injection gate failed: ${verdict.failures.join('; ')}`);
      }
    }
  } finally {
    await client.end();
  }
}

await main();

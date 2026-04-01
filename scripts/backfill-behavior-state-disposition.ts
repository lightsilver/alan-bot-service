import { Client } from 'pg';
import { deriveInitialRelationshipDisposition } from '../src/behavior/state/bootstrap-from-package.js';
import { resolveSoulvai2CliConfig, qualifiedTable } from './_soulvai2-pg-cli.ts';

type Row = {
  workspace_key: string;
  user_id: string;
  state: {
    relationship_profile?: {
      initiative_habit?: number;
      power_dynamic?: number;
    };
    personality_profile?: {
      initiative?: number;
      inhibition?: number;
      expressivity?: number;
      attachment_need?: number;
      boundary_sensitivity?: number;
      conflict_reactivity?: number;
    };
  };
};

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function parseArgValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

async function main() {
  const dryRun = hasFlag('--dry-run');
  const onlyPlaceholder = !hasFlag('--force-all');
  const limit = Number.parseInt(parseArgValue('--limit') ?? '', 10);
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const stateTable = qualifiedTable(schema, 'alan_behavior_state');
    const agentTable = qualifiedTable(schema, 'vibe_agent');
    const query = `
      select distinct s.workspace_key, s.user_id, s.state
      from ${stateTable} s
      join ${agentTable} a on a.workspace_key = s.workspace_key
      where a.status = 'active'
      order by s.workspace_key, s.user_id
      ${Number.isFinite(limit) ? `limit ${limit}` : ''}
    `;
    const result = await client.query<Row>(query);
    const changes: Array<Record<string, unknown>> = [];

    for (const row of result.rows) {
      const personality = row.state?.personality_profile;
      if (!personality) continue;
      const currentInitiativeHabit = asNumber(row.state?.relationship_profile?.initiative_habit, 0);
      const currentPowerDynamic = asNumber(row.state?.relationship_profile?.power_dynamic, 0);
      if (onlyPlaceholder && !(currentInitiativeHabit === 0 && currentPowerDynamic === 0)) {
        continue;
      }
      const derived = deriveInitialRelationshipDisposition({
        initiative: asNumber(personality.initiative, 50),
        inhibition: asNumber(personality.inhibition, 50),
        expressivity: asNumber(personality.expressivity, 50),
        attachment_need: asNumber(personality.attachment_need, 50),
        boundary_sensitivity: asNumber(personality.boundary_sensitivity, 50),
        conflict_reactivity: asNumber(personality.conflict_reactivity, 50),
      });

      if (
        derived.initiative_habit === currentInitiativeHabit
        && derived.power_dynamic === currentPowerDynamic
      ) {
        continue;
      }

      changes.push({
        workspace_key: row.workspace_key,
        user_id: row.user_id,
        before: {
          initiative_habit: currentInitiativeHabit,
          power_dynamic: currentPowerDynamic,
        },
        after: derived,
      });

      if (!dryRun) {
        const nextState = structuredClone(row.state);
        nextState.relationship_profile = {
          ...(nextState.relationship_profile ?? {}),
          initiative_habit: derived.initiative_habit,
          power_dynamic: derived.power_dynamic,
        };
        await client.query(
          `update ${stateTable}
           set state = $3::jsonb,
               updated_at = now()
           where workspace_key = $1 and user_id = $2`,
          [row.workspace_key, row.user_id, JSON.stringify(nextState)],
        );
      }
    }

    console.log(JSON.stringify({
      dry_run: dryRun,
      only_placeholder: onlyPlaceholder,
      scanned: result.rows.length,
      changed_count: changes.length,
      changes: changes.slice(0, 50),
    }, null, 2));
  } finally {
    await client.end();
  }
}

await main();

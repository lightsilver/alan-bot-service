import { Client } from 'pg';
import { qualifiedTable, resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

interface AuditRow {
  workspace_key: string;
  agent_id: string;
  mode: string;
  metadata_domain_profile: string | null;
  preset_domain_profile: string | null;
  last_message_at: string | null;
}

async function main() {
  const { connectionString, schema } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const result = await client.query<AuditRow>(
      `
        SELECT a.workspace_key,
               a.id AS agent_id,
               a.mode,
               a.metadata::jsonb->>'domain_profile' AS metadata_domain_profile,
               p.preset->>'runtime_domain_profile' AS preset_domain_profile,
               (
                 SELECT MAX(m.created_at)
                 FROM ${qualifiedTable(schema, 'vibe_message')} m
                 JOIN ${qualifiedTable(schema, 'vibe_conversation')} c
                   ON c.id = m.conversation_id
                 WHERE c.agent_id = a.id
               ) AS last_message_at
        FROM ${qualifiedTable(schema, 'vibe_agent')} a
        LEFT JOIN ${qualifiedTable(schema, 'alan_profile')} p
          ON p.workspace_key = a.workspace_key
        WHERE a.status = 'active'
          AND a.workspace_key IS NOT NULL
        ORDER BY last_message_at DESC NULLS LAST
      `,
    );

    const rows = result.rows;
    const missing: AuditRow[] = [];
    const explicit: AuditRow[] = [];

    for (const row of rows) {
      const hasDomain = row.metadata_domain_profile || row.preset_domain_profile;
      if (hasDomain) {
        explicit.push(row);
      } else {
        missing.push(row);
      }
    }

    const report = {
      generated_at: new Date().toISOString(),
      schema,
      total_active_workspaces: rows.length,
      explicit_domain_profile_count: explicit.length,
      missing_domain_profile_count: missing.length,
      missing_workspaces: missing.map((r) => ({
        workspace_key: r.workspace_key,
        agent_id: r.agent_id,
        mode: r.mode,
        last_message_at: r.last_message_at,
        fallback: 'companion_safe',
      })),
    };

    console.log(JSON.stringify(report, null, 2));

    if (missing.length > 0) {
      console.error(
        `\n⚠ ${missing.length} workspace(s) rely on companion_safe fallback (no explicit domain_profile).`,
      );
    }
  } finally {
    await client.end();
  }
}

await main();

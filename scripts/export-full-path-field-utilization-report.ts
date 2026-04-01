import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

type FieldRow = {
  layer: string;
  field: string;
  actions: string;
  full_status: string;
  limited_status: string;
  production_status: string;
  verified_by: string;
  evidence: string;
  live_data_backfill: string;
  notes: string;
  todo: string;
};

const TRACE_EVIDENCE = 'trace(local:43209070-6013-4622-9e6e-90f31c8c529d; prod-backend:da2b37d9-c365-41a8-a257-4051423be4a6; prod-site-auth:400ca2c8-a5f9-423e-8eb9-b145bfb16889)';
const TRACE_ABSENCE = 'trace(absent in local/prod traces)+code';
const TRACE_ABSENT7_POSITIVE = 'trace(local:957685cf-684b-4839-a475-08f9efea4c98)';

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

async function queryLiveDataSummary(client: Client) {
  const result = await client.query(`
    select
      count(*) as active_agents,
      count(*) filter (where a.is_public = true) as public_active_agents,
      count(*) filter (where p.card_data is null) as missing_card_data,
      count(*) filter (where coalesce(p.identity, '') = '') as missing_identity,
      count(*) filter (where coalesce(p.soul, '') = '') as missing_soul,
      count(*) filter (where (p.card_data::json->>'system_prompt') is null or (p.card_data::json->>'system_prompt') = '') as missing_system_prompt,
      count(*) filter (where (p.card_data::json->>'mes_example') is null or (p.card_data::json->>'mes_example') = '') as missing_mes_example,
      count(*) filter (where (p.card_data::json->>'post_history_instructions') is null or (p.card_data::json->>'post_history_instructions') = '') as missing_post_history,
      count(*) filter (where (p.card_data::json->'relationship_context') is null) as missing_relationship_context,
      count(*) filter (where (p.card_data::json->'emotion_dials') is null) as missing_emotion_dials,
      count(*) filter (where (p.card_data::json->'behavior_profile') is null) as missing_behavior_profile,
      count(*) filter (where s.workspace_key is null) as missing_collective_snapshot
    from soulvai2.vibe_agent a
    join soulvai2.alan_profile p on p.workspace_key = a.workspace_key
    left join soulvai2.alan_collective_snapshot s on s.workspace_key = a.workspace_key
    where a.status = 'active'
      and a.workspace_key is not null
  `);

  return result.rows[0] as Record<string, string>;
}

function buildRows(summary: Record<string, string>): FieldRow[] {
  const missingCollective = summary.missing_collective_snapshot ?? '0';
  const missingRelationshipContext = summary.missing_relationship_context ?? '0';
  const missingEmotionDials = summary.missing_emotion_dials ?? '0';
  const missingBehaviorProfile = summary.missing_behavior_profile ?? '0';

  return [
    { layer: 'card/package', field: 'system_prompt', actions: 'S,R,I(L1)', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'prompt content visible in local/prod traces', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'card/package', field: 'post_history_instructions', actions: 'S,R,I(L4)', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'phi appended in s2_input prompt', live_data_backfill: summary.missing_post_history ?? '0', notes: 'some active cards still omit it', todo: 'optional content backfill only where desired' },
    { layer: 'card/package', field: 'mes_example', actions: 'S,R,I(L2)', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'mes_example visible in prompt input', live_data_backfill: summary.missing_mes_example ?? '0', notes: 'some active cards omit it', todo: 'optional content backfill only where desired' },
    { layer: 'card/package', field: 'output_style', actions: 'S,R,C', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'metrics.output_style + directive selection in traces', live_data_backfill: '0', notes: 'falls back safely', todo: '' },
    { layer: 'card/package', field: 'custom_emotions', actions: 'R,C', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_ABSENT7_POSITIVE}+code+test`, evidence: 'card_authoring_metadata.custom_emotions + S1 custom emotion prompt state in real chat trace', live_data_backfill: '0', notes: 'verified with real chat on seeded public Roxy', todo: '' },
    { layer: 'card/package', field: 'card_data.behavior_profile', actions: 'S(authoring metadata)', full_status: 'AUTHORING_METADATA_ONLY', limited_status: 'AUTHORING_METADATA_ONLY', production_status: 'AUTHORING_METADATA_ONLY', verified_by: `${TRACE_ABSENT7_POSITIVE}+code`, evidence: 'card_authoring_metadata.behavior_profile visible in real chat trace', live_data_backfill: missingBehaviorProfile, notes: 'compile-time / authoring metadata, now trace-visible in real chat', todo: 'keep as authoring metadata or wire a real runtime consumer explicitly' },

    { layer: 'request-runtime', field: 'effective_level', actions: 'C,T -> R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'relationship runtime contract + full_path_evidence', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'request-runtime', field: 'warmth_boosted', actions: 'C,T -> R,C', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'relationship runtime contract', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'request-runtime', field: 'intensity', actions: 'C,T -> R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'emotion_dials in prompt_context', live_data_backfill: missingEmotionDials, notes: 'public/auth path can default to 50 bundle', todo: 'optional card-data backfill for richer authoring' },
    { layer: 'request-runtime', field: 'resilience', actions: 'C,T -> R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'emotion_dials in prompt_context', live_data_backfill: missingEmotionDials, notes: 'same as intensity', todo: '' },
    { layer: 'request-runtime', field: 'expressiveness', actions: 'C,T -> R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'emotion_dials in prompt_context', live_data_backfill: missingEmotionDials, notes: 'same as intensity', todo: '' },
    { layer: 'request-runtime', field: 'restraint', actions: 'C,T -> R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'emotion_dials in prompt_context', live_data_backfill: missingEmotionDials, notes: 'same as intensity', todo: '' },
    { layer: 'request-runtime', field: 'installed_skills', actions: 'C,T -> I(prose)', full_status: 'PROMPT_VISIBLE_EXECUTION_LIGHT', limited_status: 'CARRIED', production_status: 'PROMPT_VISIBLE_EXECUTION_LIGHT', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'full-path-context.ts + traces + remote log skills=1', live_data_backfill: '0', notes: 'visible in full-path prose only; no planner consumer', todo: 'decide whether to keep documentary or add execution semantics' },
    { layer: 'request-runtime', field: 'active_scenario', actions: 'C,T -> I(prose)', full_status: 'PROMPT_VISIBLE_EXECUTION_LIGHT', limited_status: 'CARRIED', production_status: 'PROMPT_VISIBLE_EXECUTION_LIGHT', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'full-path-context.ts + traces + remote log scenario=1', live_data_backfill: '0', notes: 'visible in full-path prose only; no planner consumer', todo: 'decide whether to keep documentary or add execution semantics' },
    { layer: 'request-runtime', field: 'xp', actions: 'C,T', full_status: 'CARRIED', limited_status: 'CARRIED', production_status: 'CARRIED', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'present in request overlay traces, no downstream semantic effect', live_data_backfill: '0', notes: 'dead request baggage', todo: 'remove from overlay unless real consumer is added' },
    { layer: 'request-runtime', field: 'level', actions: 'C,T -> R', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'fallback for effective_level', live_data_backfill: '0', notes: 'healthy', todo: '' },

    { layer: 'behavior-state', field: 'relationship_profile.familiarity_score', actions: 'R,I', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt snapshot and decision basis in limited', live_data_backfill: '0', notes: 'main reply path still lacks planner consumer in primary', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.trust_score', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+logs+code`, evidence: 'behavior_state_post + bridge state-saved trust', live_data_backfill: '0', notes: 'partial evolution in primary via bridge', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.attachment_score', actions: 'R,I', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt snapshot', live_data_backfill: '0', notes: 'same pattern as familiarity', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.safety_score', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+logs+code`, evidence: 'behavior_state_post + bridge state-saved safety', live_data_backfill: '0', notes: 'partial evolution in primary via bridge', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.initiative_habit', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt snapshot', live_data_backfill: '0', notes: 'limited path live; primary mostly documentary', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.rupture_load', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt lines + state post', live_data_backfill: '0', notes: 'partial evolution in primary via bridge', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'relationship_profile.power_dynamic', actions: 'S,prompt-exposed', full_status: 'DEAD_EXPOSED', limited_status: 'DEAD_EXPOSED', production_status: 'DEAD_EXPOSED', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'schema + prompt snapshot only', live_data_backfill: '0', notes: 'not a deliberate runtime consumer', todo: 'keep deprecated or remove' },

    { layer: 'behavior-state', field: 'personality_profile.initiative', actions: 'S only', full_status: 'DEAD', limited_status: 'DEAD', production_status: 'DEAD', verified_by: `${TRACE_ABSENT7_POSITIVE}+code`, evidence: 'behavior_state_pre.personality_profile.initiative visible in real chat trace', live_data_backfill: '0', notes: 'trace-visible state, but no runtime consumer', todo: 'remove or add real consumer' },
    { layer: 'behavior-state', field: 'personality_profile.inhibition', actions: 'R side-effect + I prose snapshot', full_status: 'SIDE', limited_status: 'SIDE', production_status: 'SIDE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'public-life bridge + snapshot', live_data_backfill: '0', notes: 'not main reply driver', todo: '' },
    { layer: 'behavior-state', field: 'personality_profile.expressivity', actions: 'R side-effect + I prose snapshot', full_status: 'SIDE', limited_status: 'SIDE', production_status: 'SIDE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'public-life bridge + snapshot', live_data_backfill: '0', notes: 'not request dial expressiveness', todo: '' },
    { layer: 'behavior-state', field: 'personality_profile.attachment_need', actions: 'S only', full_status: 'DEAD', limited_status: 'DEAD', production_status: 'DEAD', verified_by: `${TRACE_ABSENT7_POSITIVE}+code`, evidence: 'behavior_state_pre.personality_profile.attachment_need visible in real chat trace', live_data_backfill: '0', notes: 'trace-visible state, but no runtime consumer', todo: 'remove or add real consumer' },
    { layer: 'behavior-state', field: 'personality_profile.boundary_sensitivity', actions: 'R side-effect + I prose snapshot', full_status: 'SIDE', limited_status: 'SIDE', production_status: 'SIDE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'public-life bridge + snapshot', live_data_backfill: '0', notes: 'not main reply driver', todo: '' },
    { layer: 'behavior-state', field: 'personality_profile.conflict_reactivity', actions: 'S only', full_status: 'DEAD', limited_status: 'DEAD', production_status: 'DEAD', verified_by: `${TRACE_ABSENT7_POSITIVE}+code`, evidence: 'behavior_state_pre.personality_profile.conflict_reactivity visible in real chat trace', live_data_backfill: '0', notes: 'trace-visible state, but no runtime consumer', todo: 'remove or add real consumer' },

    { layer: 'behavior-state', field: 'goal_stack.domain_goals', actions: 'R,W snapshot/limited', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'full_path_evidence.goal_stack', live_data_backfill: '0', notes: 'limited path healthy', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'goal_stack.character_goals', actions: 'R,W snapshot/limited', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'full_path_evidence.goal_stack', live_data_backfill: '0', notes: 'limited path healthy', todo: 'primary state lifecycle convergence' },
    { layer: 'behavior-state', field: 'goal_stack.turn_goals', actions: 'R,W snapshot/limited', full_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_NO_MAIN_CONSUMER', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'full_path_evidence.goal_stack', live_data_backfill: '0', notes: 'limited path healthy', todo: 'primary state lifecycle convergence' },

    { layer: 'behavior-state', field: 'current_emotion_state.valence', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'behavior_state_post current_emotion_state', live_data_backfill: '0', notes: 'healthy but primary lacks full planner loop', todo: '' },
    { layer: 'behavior-state', field: 'current_emotion_state.arousal', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'behavior_state_post current_emotion_state', live_data_backfill: '0', notes: 'same as valence', todo: '' },
    { layer: 'behavior-state', field: 'current_emotion_state.sparse_tags', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+logs+code`, evidence: 'tags in prompt + state post + bridge log emotion_tags', live_data_backfill: '0', notes: 'anxiety/hurt have strongest rules', todo: 'optionally extend rule grounding for more tags' },
    { layer: 'behavior-state', field: 'cognitive_modifiers[*]', actions: 'R,W,C,I(prose)', full_status: 'PROMPT_VISIBLE_STATEFUL', limited_status: 'LIVE_STATE', production_status: 'PROMPT_VISIBLE_STATEFUL', verified_by: `${TRACE_EVIDENCE}+code+test`, evidence: 'prompt lines + tests + time-sync', live_data_backfill: '0', notes: 'not first-class structured planner input', todo: 'decide whether to keep prose-only or add structured semantics' },
    { layer: 'behavior-state', field: 'threshold_overrides.trigger_initiative', actions: 'C,R,I', full_status: 'PROMPT_VISIBLE', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt line + planner consumer', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'behavior-state', field: 'threshold_overrides.trigger_repair', actions: 'C,R,I', full_status: 'PROMPT_VISIBLE', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt line + planner consumer', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'behavior-state', field: 'threshold_overrides.trigger_protest', actions: 'C,I', full_status: 'PROMPT_VISIBLE_AUDIT_ONLY', limited_status: 'HALF', production_status: 'PROMPT_VISIBLE_AUDIT_ONLY', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt line + no planner consumer', live_data_backfill: '0', notes: 'audit-only today', todo: 'add planner consumer or keep audit-only' },
    { layer: 'behavior-state', field: 'threshold_overrides.trigger_closure', actions: 'C,I', full_status: 'PROMPT_VISIBLE_AUDIT_ONLY', limited_status: 'HALF', production_status: 'PROMPT_VISIBLE_AUDIT_ONLY', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'computed + no planner consumer', live_data_backfill: '0', notes: 'audit-only today', todo: 'add planner consumer or keep audit-only' },
    { layer: 'behavior-state', field: 'await_contract', actions: 'R,W,C,I', full_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', limited_status: 'LIVE', production_status: 'PROMPT_VISIBLE_PARTIAL_EVOLUTION', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'prompt line + resolved status in state post', live_data_backfill: '0', notes: 'primary path partial; limited path healthy', todo: 'primary state lifecycle convergence' },

    { layer: 'S1', field: 'emotional_interpretation', actions: 'R,C,W', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'system1_output_raw', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'S1', field: 'custom_deltas', actions: 'R,C,W', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_ABSENT7_POSITIVE}+code+test`, evidence: 'system1_output_raw.custom_deltas.jealousy in real chat trace', live_data_backfill: '0', notes: 'healthy after fix; verified with seeded custom emotion on public Roxy', todo: '' },
    { layer: 'S1', field: 'wi_expansion', actions: 'R,C,I', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'wi.activated_ids + raw s1 output', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'S1', field: 'memory_consolidation', actions: 'R,C -> update_memory', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'action_types include update_memory', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'S1', field: 'social_actions', actions: 'R,C -> post/react', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_ABSENT7_POSITIVE}+code`, evidence: 'system1_output_raw.social_actions comment reaction in real chat trace', live_data_backfill: '0', notes: 'verified with real chat after social-context wiring fix', todo: '' },
    { layer: 'S1', field: 'cognitive_projection', actions: 'R,C', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'system1_output_raw.cognitive_projection', live_data_backfill: '0', notes: 'used in full prompt and limited adapter', todo: '' },
    { layer: 'S1', field: 'event_classification.importance', actions: 'R,C', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+code`, evidence: 'system1_output_raw.event_classification.importance', live_data_backfill: '0', notes: 'healthy', todo: '' },

    { layer: 'transport', field: 'display_segments', actions: 'R,C,T', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}`, evidence: 'display_segments in local and remote traces; SSE/site output', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'transport', field: 'chunk_streaming', actions: 'T', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}`, evidence: 'authenticated site SSE stream + backend traces', live_data_backfill: '0', notes: 'healthy', todo: '' },
    { layer: 'transport', field: 'first_visible_token', actions: 'C metric', full_status: 'LIVE', limited_status: 'LIVE', production_status: 'LIVE', verified_by: `${TRACE_EVIDENCE}+logs`, evidence: 'pipeline TTFT log lines correlated with traced turns', live_data_backfill: '0', notes: 'still text-delta biased', todo: 'optional metric split for first-any-chunk vs first-visible-text' },
  ];
}

function writeCsv(filePath: string, rows: FieldRow[]) {
  const headers = Object.keys(rows[0] ?? {}) as Array<keyof FieldRow>;
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((key) => csvEscape(String(row[key] ?? ''))).join(',')),
  ];
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
}

function writeJson(filePath: string, summary: Record<string, string>, rows: FieldRow[]) {
  fs.writeFileSync(
    filePath,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        summary,
        rows,
      },
      null,
      2,
    ),
    'utf8',
  );
}

function writeSpreadsheetXml(filePath: string, rows: FieldRow[]) {
  const headers = Object.keys(rows[0] ?? {}) as Array<keyof FieldRow>;
  const cells = (values: string[]) =>
    values
      .map(
        (value) =>
          `<Cell><Data ss:Type="String">${xmlEscape(value)}</Data></Cell>`,
      )
      .join('');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="FieldUtilization">
    <Table>
      <Row>${cells(headers.map(String))}</Row>
      ${rows
        .map((row) => `<Row>${cells(headers.map((key) => String(row[key] ?? '')))}</Row>`)
        .join('\n')}
    </Table>
  </Worksheet>
</Workbook>`;
  fs.writeFileSync(filePath, xml, 'utf8');
}

async function main() {
  const { connectionString } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const summary = await queryLiveDataSummary(client);
    const rows = buildRows(summary);
    const outDir = path.join(process.cwd(), 'reports');
    fs.mkdirSync(outDir, { recursive: true });
    const base = path.join(outDir, 'full-path-field-utilization-2026-04-01');
    writeJson(`${base}.json`, summary, rows);
    writeCsv(`${base}.csv`, rows);
    writeSpreadsheetXml(`${base}.xml`, rows);
    console.log(JSON.stringify({
      generated_at: new Date().toISOString(),
      summary,
      rows: rows.length,
      files: [`${base}.json`, `${base}.csv`, `${base}.xml`],
    }, null, 2));
  } finally {
    await client.end();
  }
}

await main();

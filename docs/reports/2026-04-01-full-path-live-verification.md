# Full-Path Live Verification Report

Date: 2026-04-01

## Scope

This report covers three things:

1. live data repair for missing collective snapshots
2. runtime verification of full-path field utilization
3. authenticated and public production-path validation against `soulvai.com` and `usa-ny`

## Data Repair

### Repaired

- missing `alan_collective_snapshot` rows for active workspaces

### Method

- script: `scripts/backfill-soulvai2-collective-snapshots.ts`
- dry-run:

```bash
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --dry-run --latest=50
```

- apply:

```bash
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --latest=50
```

### Result

- missing snapshots detected: `18`
- backfilled snapshots: `18`
- `npm run verify:soulvai2:release-gate` passed after backfill

## Verification Targets

### Controlled backend verification target

Public Roxy:

- `agent_id`: `9cc7a54a-64d8-4d2b-b496-445ec8b278c3`
- `workspace_key`: `9cc7a54a-64d8-4d2b-b496-445ec8b278c3`

Controlled user scope used for backend CRUD verification:

- `user_id`: `82SbgrdrL30dIwUVfWQEuQoRIsn2hRY9`

Temporary verification data inserted and then restored:

- `installed_skills = ["writing-assistant"]`
- `active_scenario = { id: "date-together", name: "date-together" }`
- seeded `alan_behavior_state` with:
  - relationship profile
  - current emotion state
  - cognitive modifiers
  - threshold overrides
  - await contract
  - goal stack

### Production authenticated verification target

Fixed production account:

- `email`: `jacobsonkuo74@gmail.com`

Authenticated production chat path:

- `https://soulvai.com/api/vibe/agents/9cc7a54a-64d8-4d2b-b496-445ec8b278c3/chat`

## Local / Backend Evidence

### Local controlled chat

Endpoint:

- `POST http://127.0.0.1:7211/soulvai2/chat`

Result:

- `trace_id`: `43209070-6013-4622-9e6e-90f31c8c529d`

Confirmed in trace:

- `request_overlay.installed_skills = ["writing-assistant"]`
- `request_overlay.active_scenario = { id: "date-together", name: "date-together" }`
- `prompt_context.behavior_runtime_context` contains:
  - installed skills line
  - active scenario line
  - cognitive modifiers line
  - threshold override lines
  - await contract line
  - goal stack line
  - relationship profile derived lines
  - current emotion tag lines
- `behavior_state_pre` and `behavior_state_post` both present
- `await_contract.status` changed from `active` to `resolved`
- `relationship_profile.trust_score` changed `30 -> 31`
- `relationship_profile.safety_score` changed `80 -> 81`
- `temporal_context.interaction_momentum` changed `42 -> 48`
- `current_emotion_state` changed

### Local runtime logs

Observed log lines:

- `[clawti-engine] full-path-context-built ... skills=1 scenario=1 cognitive_modifiers=2 ...`
- `[behavior-public-life-bridge] state-saved ...`

## Production Evidence

### Direct backend production call

Endpoint:

- `POST http://127.0.0.1:7090/soulvai2/chat` on `usa-ny`

Result:

- `trace_id`: `da2b37d9-c365-41a8-a257-4051423be4a6`

Confirmed in trace:

- `request_overlay.installed_skills = ["writing-assistant"]`
- `request_overlay.active_scenario = { id: "date-together", name: "date-together" }`
- `prompt_context.behavior_runtime_context` present
- `behavior_state_pre` present
- `behavior_state_post` present

### Authenticated website production call

Account:

- `jacobsonkuo74@gmail.com`

Character:

- public Roxy (`9cc7a54a-64d8-4d2b-b496-445ec8b278c3`)

Endpoint:

- `POST https://soulvai.com/api/vibe/agents/9cc7a54a-64d8-4d2b-b496-445ec8b278c3/chat`

Result:

- `conversationId`: `951a0d48-222a-4dff-b282-cfaa92839025`
- `trace_id`: `400ca2c8-a5f9-423e-8eb9-b145bfb16889`
- transport: `text/event-stream`
- engine header: `x-vibe-engine: bot-service`

Confirmed in production trace:

- `request_overlay.relationship`
- `request_overlay.emotion_dials`
- `request_overlay.installed_skills = []`
- `request_overlay.active_scenario = null`
- `prompt_context.behavior_runtime_context` present
- `behavior_state_pre` present
- `behavior_state_post` present
- `memory_consolidation` created `update_memory`
- `public_life_bridge` executed

### Production logs (`usa-ny`)

Observed:

- `[clawti-engine] full-path-context-built workspace=9cc7a54a-... skills=0 scenario=0 cognitive_modifiers=0 ...`
- `[behavior-public-life-bridge] state-saved character=9cc7a54a-... trust=57 safety=60 rupture=2 momentum=86 await=none emotion_tags=4`

## Cleanup

### Controlled backend cleanup

The temporary controlled data on public Roxy was restored:

- temporary `writing-assistant` row removed
- temporary `date-together` row removed
- original `alan_behavior_state` restored

### Production authenticated cleanup

The authenticated production validation created:

- one temporary Better Auth session
- one conversation
- two messages

Cleanup completed:

- temporary session deleted
- conversation deleted
- messages deleted
- fixed production account password restored to original hash

## Exported Field Table

Generated files:

- `reports/full-path-field-utilization-2026-04-01.json`
- `reports/full-path-field-utilization-2026-04-01.csv`
- `reports/full-path-field-utilization-2026-04-01.xml`

Notes:

- `csv` can be opened directly in Excel
- `xml` is SpreadsheetML and can also be opened by Excel as a workbook
- `json` preserves the full machine-readable status data and live data summary counts

## Live Missing Field Summary

At export time:

- `active_agents = 55`
- `public_active_agents = 17`
- `missing_card_data = 0`
- `missing_identity = 0`
- `missing_soul = 0`
- `missing_system_prompt = 11`
- `missing_mes_example = 10`
- `missing_post_history = 0`
- `missing_relationship_context = 36`
- `missing_emotion_dials = 34`
- `missing_behavior_profile = 37`
- `missing_collective_snapshot = 0`

Interpretation:

- `collective_snapshot` was the only immediate release-gate data defect and has been repaired
- `relationship_context` and `emotion_dials` remain optional authoring/runtime-enrichment fields; they should be handled by a separate backfill policy rather than emergency repair
- `behavior_profile` should be treated as authoring / compile-time metadata, not as a required live runtime field

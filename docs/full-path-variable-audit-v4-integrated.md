# Full-Path Variable Audit v4 (Integrated)

Date: 2026-03-31

Supersedes as the canonical interpretation:
- `docs/full-path-variable-audit-v3-corrected.md`

Post-v4 update note:
- As of the 2026-04-01 Goal 1 semantic pass, the current runtime export reports `51/51` fields as `LIVE` in `reports/goal1-51-field-canonical-matrix-2026-04-01.{json,csv,md}`.
- PG adapter parity has since landed on `main`
- `installed_skills` / `active_scenario` are now prompt-visible in gated `behaviorRuntimeContext` prose, though they still have no dedicated planner / delivery consumer
- `cognitive_modifiers[*]` are now prompt-visible summaries in gated `behaviorRuntimeContext`, not purely state-only
- `custom_deltas` schema / prompt / parser are now aligned to `±0.3`
- the canonical production-path decision is now accepted as "keep primary, upgrade incrementally"
- the latest field-by-field runtime export lives in `reports/full-path-field-utilization-2026-04-01.{json,csv,xml}`
- after `40e1b89`, the remaining Goal 1 gaps narrowed:
  - `xp` is now a live runtime budget input, not dead baggage
  - `cognitive_modifiers[*]` are now applied on delivery commit and read by planner logic, though production traces still show weak practical activation
  - `trigger_protest` / `trigger_closure` are no longer audit-only in limited mode
  - `attachment_need` / `conflict_reactivity` are no longer dead fields; they now shape threshold derivation, and `conflict_reactivity` also affects planner intensity
  - `power_dynamic` and `initiative_habit` no longer sit at production `0/0` placeholders after the 2026-04-01 disposition backfill
  - `initiative_habit` is now also surfaced in the primary full-path prompt supplement, with live production trace evidence
  - `cognitive_projection` / `behavior_profile` now have production primary-path prompt consumers as of 2026-04-01, though they are still weaker than fully structured planner-owned semantics

Reads together with:
- `.worktrees/main-control/docs/full-path-variable-audit-v2-corrected.md`
- `docs/spec-implementation-status-and-bugs.md`
- `docs/debug/specs/alan-behavior-engine-dev-spec.md`
- `docs/ARCHITECTURE.md`
- `docs/INTEGRATION-GUIDE.md`
- `docs/DEVELOPMENT-PLAN.md`
- `docs/API-REFERENCE.md`

## Evidence Freshness

All file and line references in this document reflect the local workspace snapshot on 2026-03-31.

They are point-in-time evidence, not permanent anchors. If later commits shift line numbers, refresh the references before treating this as a release artifact.

## Purpose

This document is the integrated answer to the question:

> Along the real `soulvai2` chat path, which variables are actually used end to end across `card/package -> request runtime -> behavior state -> S1 -> transport`, which are only partial or side-path variables, which are dead, and what are the highest-priority bugs and TODOs?

This is not only a variable matrix.

It also resolves three recurrent sources of confusion:

1. `engine.ts` vs `clawti-engine.ts`
2. `Full(primary)` vs `Limited(canary)`
3. "runtime state exists in schema" vs "runtime state is actually consumed in the main reply path"

## Direct Answer

The short answer is:

1. `card/package`, request-side relationship/dial fields, most S1 outputs, and transport are in relatively good shape.
2. PG adapter prompt parity is now present on `main`; the biggest remaining gap is no longer prompt injection, but the fact that `primary` still lacks the full spec-aligned planner / state-settlement lifecycle.
3. The more serious architectural truth is that the repo-shipped runtime currently runs `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE="primary"` in both `.env.local` and `.env.server`, which means the main chat reply path is still the legacy `Pipeline.run` path, not the spec-aligned planner / limited-S2 path.
4. `Full(primary)` is not fully frozen, but it is also not running the spec's unified behavior kernel lifecycle. It receives a partial post-reply state write through the public-life bridge when side effects are allowed.
5. `Limited(canary)` is the path that most closely matches the behavior-engine spec. Today it is the better-implemented kernel path, but it is not the repo-shipped runtime mode.

## Canonical Runtime Reality

### Real Product Chat Chain

```text
soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts
  -> soulvai2/src/lib/bot-service-client.ts chatStream/chat
  -> alan-bot-service /soulvai2/chat or /soulvai2/chat/stream
  -> src/server/routes/shared/pg-chat-routes.ts
  -> src/server/message-inbox.ts
  -> src/storage/pg/clawti-engine.ts AlanBotEngine.run()
  -> Pipeline.run()
  -> optional limited kernel / limited S2 / delivery commit / public-life bridge
```

Evidence:

- `soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts:801-820`
- `soulvai2/src/lib/bot-service-client.ts:538-608`
- `src/server/routes/shared/pg-chat-routes.ts:307-317`
- `src/server/routes/shared/pg-chat-routes.ts:417-422`
- `src/storage/pg/clawti-engine.ts:1109-1137`
- `src/storage/pg/clawti-engine.ts:1778-1793`

### Repo-Shipped Env Reality

Code defaults:

- `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE` defaults to `off`
- `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` defaults to `false`

Repo-shipped env files:

- `.env.local` sets `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE="primary"`
- `.env.local` sets `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE="inherit"`
- `.env.local` sets `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true`
- `.env.server` sets the same three values

Evidence:

- `src/server/config.ts:138-155`
- `.env.local:58-79`
- `.env.server:60-81`

Important interpretation:

- The code default is not the same thing as the repo-shipped runtime setting.
- Therefore, "the gate defaults to false" is true as a code-default fact, but incomplete as a deployment-like statement for this repo snapshot.

## Runtime Mode Matrix

| Mode | Main reply path | Planner / limited S2 | Full-path behavior context supplement | State evolution | Current reality |
| --- | --- | --- | --- | --- | --- |
| `off` | legacy `Pipeline.run` only | no | no | pipeline-local emotion path only | code default fallback |
| `primary` | legacy `Pipeline.run` | no | yes, when `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true` | partial post-turn evolution via public-life bridge when side effects are allowed | repo-shipped env |
| `canary` | legacy `Pipeline.run` plus limited kernel override | yes | no `behaviorRuntimeContext` block, but limited S2 prompt consumes runtime state directly | yes, through limited kernel lifecycle | better spec alignment, not repo-shipped env |

## What v3 Got Right

These v3 conclusions remain correct:

1. v2 was right to separate `engine.ts` from `clawti-engine.ts`.
2. `initiative_habit` is not dead; it is a real planner / decision-basis field in limited mode.
3. `familiarity_score` and `attachment_score` are real limited-path gates.
4. `trigger_repair` is fully consumed; `trigger_protest` and `trigger_closure` are only half-connected.
5. `installed_skills` and `active_scenario` are no longer trace-only; they are prompt-visible in gated full-path prose, but still have no dedicated planner / delivery consumer.
6. `xp` is still dead on the consumer side.
7. `card_data.behavior_profile` is not a runtime consumer field; it is best treated as authoring / compile-time metadata unless a real runtime use is later introduced.
8. several personality fields are not really runtime drivers.
9. `soulvai2` docs are ahead of reality and currently over-claim PG parity.

## What v3 Needed Correcting

### 1. `Full(primary)` is weaker than v3 made it sound

v3 correctly showed many behavior-state variables as `NONE` on the `Full(primary)` main reply path.

But it still underplayed the operational consequence:

- in the repo-shipped env, `primary` is the active mode
- so many variables that are "healthy in limited only" are not healthy in the actually configured runtime path

This is stronger than a theoretical mode split. It is the current repo-shipped reality.

### 2. `Full(primary)` is not fully frozen

Claude's follow-up correctly raised the question, but the strongest version of the claim is too broad.

What is true:

- `Full(primary)` does not run the limited kernel block
- so it does not get the full spec-aligned sequence of:
  - cadence learner
  - turn goal refresh
  - threshold refresh
  - planner
  - limited S2
  - delivery-committed await-contract lifecycle

What is also true:

- when `public_life_side_effects_allowed === true`, `Full(primary)` still calls `runBehaviorPublicLifeBridge(...)`
- that bridge performs:
  - `event_ingestion`
  - `resolveAwaitContractInState`
  - `processIncomingEvent`
  - `saveState`

So the best description is not "fully frozen".

The best description is:

> `Full(primary)` has a partial, post-reply state write path, but it does not run the unified spec-aligned kernel lifecycle.

Evidence:

- `src/storage/pg/clawti-engine.ts:2435-2466`
- `src/server/behavior-public-life-bridge.ts:94-139`

### 3. `power_dynamic` should be treated more harshly

v3 called `power_dynamic` `HALF` because it can appear inside the full relationship snapshot JSON of limited S2 prompt construction.

That is technically true, but operationally too generous.

There is still no intentional planner or state-machine consumer.

Best integrated interpretation:

- `power_dynamic` is effectively `DEAD-EXPOSED`
- it survives in schema and may be serialized, but there is no grounded behavior logic behind it

### 4. `cognitive_modifiers[*]` are live state, but not a bug-level P1

v3 classified them better than v2 by no longer calling them dead.

Claude's priority adjustment is reasonable:

- they are real state because `time-sync` decays them and may add `feeling_ignored`
- but deciding whether they should shape reply generation is a feature decision, not an immediate correctness bug

Best integrated priority:

- keep the diagnosis
- lower the priority from `P1` to `P2`

Evidence:

- `src/behavior/time-sync/index.ts:50-87`

### 5. `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` needs a dual interpretation

v3 under-emphasized this, while Claude over-simplified it.

The integrated truth is:

- code default: `false`
- repo-shipped env: `true`
- remote production: unknown unless separately verified

So the TODO is not just "enable the flag".

The TODO is:

1. keep the gate explicit
2. verify target deployment env
3. ensure PG adapter parity exists before relying on the flag

## Integrated Variable Status

This section compresses the detailed matrix from `v3` into canonical interpretation classes.

### A. Healthy End-to-End in Both Main Runtime Modes

These are the strongest areas of the system:

- `system_prompt`
- `post_history_instructions`
- `mes_example`
- `output_style`
- `custom_emotions`
- request runtime dials:
  - `effective_level`
  - `warmth_boosted`
  - `intensity`
  - `resilience`
  - `expressiveness`
  - `restraint`
- S1 outputs:
  - `emotional_interpretation`
  - `custom_deltas`
  - `wi_expansion`
  - `memory_consolidation`
  - `social_actions`
  - `event_classification.importance`
- transport:
  - `display_segments`
  - chunk streaming
  - TTFT / first visible token metric

These are the places where the implementation is already closest to "well utilized".

### B. Healthy Only in `Limited(canary)`

These variables have real consumers in the spec-aligned kernel path, but that path is not the repo-shipped runtime mode:

- `relationship_profile.trust_score`
- `relationship_profile.familiarity_score`
- `relationship_profile.attachment_score`
- `relationship_profile.safety_score`
- `relationship_profile.initiative_habit`
- `relationship_profile.rupture_load`
- `goal_stack.turn_goals`
- `goal_stack.domain_goals`
- `goal_stack.character_goals`
- `current_emotion_state.valence`
- `current_emotion_state.arousal`
- `current_emotion_state.sparse_tags.*`
- `threshold_overrides.trigger_initiative`
- `threshold_overrides.trigger_repair`
- `await_contract`
- `cognitive_projection` as a limited-S1 interpretation input

These are not dead.

But in repo-shipped `primary`, they are not enjoying their intended planner / limited-S2 semantics.

### C. Partially Active in `Full(primary)`, But Not Through the Intended Main Kernel Path

These fields can still evolve in repo-shipped `primary`, but only through the post-reply public-life bridge state write path:

- `trust_score`
- `safety_score`
- `rupture_load`
- `initiative_habit`
- `temporal_context.interaction_momentum`
- `current_emotion_state.valence`
- `current_emotion_state.arousal`
- `current_emotion_state.sparse_tags.*`
- `await_contract` resolution path when applicable
- `temporal_context.last_state_settled_at`

This is the critical nuance that neither v2 nor the strongest version of Claude's later critique fully captured:

> `Full(primary)` is neither fully inert nor spec-aligned. It is partially evolving through a side bridge.

### D. Prompt-Visible But Execution-Light

These fields are no longer trace-only. They can surface in gated `behaviorRuntimeContext` prose, but they still do not buy dedicated planner or delivery semantics:

- `installed_skills`
- `active_scenario`

### E. Carried But Not Consumed

These fields cost request construction and often DB reads, but do not currently buy runtime behavior:

- `xp`

### F. Side-Surface Only

These fields are not dead, but they currently influence side effects rather than the main reply path:

- `personality_profile.inhibition`
- `personality_profile.expressivity`
- `personality_profile.boundary_sensitivity`

Current consumer:

- public-life dispatch modulation only

Evidence:

- `src/server/behavior-public-life-bridge.ts:196-205`

### G. Live State, But Not Fully Reply-Grounded

This bucket currently has one important member:

- `cognitive_modifiers[*]`

Why:

- they are maintained by `time-sync`
- they can be added on await-contract breach
- they are now prompt-visible in gated prose
- but they are not yet first-class structured planner / S1 inputs

### H. Half-Connected

- `threshold_overrides.trigger_protest`
- `threshold_overrides.trigger_closure`

Reason:

- computed
- summarized
- no matching planner rule

### H. Dead or Dead-Exposed

Dead:

- `personality_profile.initiative`
- `personality_profile.attachment_need`
- `personality_profile.conflict_reactivity`

Dead-exposed:

- `relationship_profile.power_dynamic`

## Integrated Review of `docs/spec-implementation-status-and-bugs.md`

### Correct and Valuable

This document is useful and mostly correct when it says:

1. runtime state schema is mostly present
2. field ownership discipline is good
3. trigger matrix coverage is broad
4. await-contract lifecycle is one of the strongest implemented areas
5. planner schema is substantially implemented
6. golden regression and debug/replay infrastructure are real strengths
7. plaza topology, general tool orchestration, media payload execution, and some trigger handlers remain under-implemented

### Needs Correction or Tightening

#### Bug 1: "Full(primary) has no state settlement or planner"

Integrated correction:

- "no planner" is correct for the main reply path
- "no state settlement" is too absolute

Better wording:

> `Full(primary)` lacks the spec-aligned kernel state lifecycle and planner path, but still performs partial post-reply state updates through the public-life bridge when side effects are allowed.

#### Bug 9: "full-path gate defaults to false"

Integrated correction:

- correct at code-default level
- incomplete at repo-shipped env level

Better wording:

> The gate defaults to `false` in code, but the checked-in `.env.local` and `.env.server` set it to `true`; deployment truth still needs explicit verification.

#### Architecture gap wording

The section contrasting `Full(primary)` vs `Limited(canary)` is conceptually strong and worth keeping.

But it should add one sentence:

> In the current repo-shipped env, `primary` is active, so the legacy-vs-kernel split is not hypothetical.

## Architecture-Level Conclusion

The deepest issue is not any single variable.

It is this:

```text
Spec target:
  one unified behavior kernel lifecycle

Current implementation:
  legacy full reply path
  + optional limited kernel path
  + optional post-reply public-life state bridge
```

That means the system currently has three layers of behavior semantics:

1. legacy full prompt assembly and reply generation
2. limited planner / limited S2 kernel semantics
3. post-reply public-life state mutation semantics

The architectural question is therefore:

> Should the product converge by upgrading `Full(primary)` until it matches the spec, or by switching the product to `Limited(canary)` and promoting that path to canonical?

This is a product architecture decision, not only a plumbing task.

## Final Bug and Debt Sequence

### P0

1. The repo-shipped runtime mode is `primary`, but `primary` still lacks the spec-aligned main kernel lifecycle.
2. `soulvai2` docs and some repo docs have historically drifted around prompt visibility and parity claims.

### P1

3. Keep the accepted canonical path decision and implementation docs aligned: `primary` is the chosen production path, upgraded incrementally.
4. `installed_skills` and `active_scenario` now incur real query/transport cost and prompt visibility, but still lack dedicated planner / delivery semantics.
5. `xp` is dead on the consumer side.
6. The system must keep documenting that `primary` currently relies on a post-reply public-life bridge for partial state evolution.

### P2

7. `cognitive_modifiers[*]` are now prompt-visible, but still need an explicit decision about whether they should become first-class structured inputs.
8. `trigger_protest` and `trigger_closure` need real planner rules or should remain audit-only.
9. personality fields need cleanup:
   - `initiative`
   - `attachment_need`
   - `conflict_reactivity`
10. tool/media/plaza gaps remain open against the spec.

### P3

11. `card_data.behavior_profile` remains compile-time metadata without a runtime consumer.
12. `power_dynamic` is effectively dead-exposed.
13. `fact_sync` and `monetization_event` remain partial.

## Integrated TODO List

| Priority | TODO | Why |
| --- | --- | --- |
| `P0` | Keep architecture docs, API docs, and decision docs aligned with the now-landed PG adapter parity and accepted `primary` path | Prevent fresh doc drift after the prompt-parity fix |
| `P1` | If `primary` remains canonical, explicitly design and implement its missing state lifecycle pieces instead of relying on public-life bridge side writes | `primary` is currently only partially evolving, not spec-aligned |
| `P1` | Remove `xp` from runtime overlay unless it gets a real consumer | Dead request-time baggage |
| `P1` | Decide whether prompt-visible `installed_skills` / `active_scenario` should stay documentary or gain dedicated planner / delivery semantics | They are now visible but still execution-light |
| `P2` | Decide whether prompt-visible `cognitive_modifiers[*]` should remain lightweight prose or become first-class structured inputs | Real state, incomplete semantics |
| `P2` | Add planner consumers for `trigger_protest` / `trigger_closure`, or downgrade them to audit-only | Currently half-connected |
| `P2` | Clean up personality profile runtime semantics: add consumers or remove dead fields | Current schema is stronger than current behavior semantics |
| `P2` | Continue spec-gap work for tool orchestration, media payload delivery, and plaza topology | These remain real spec deltas |
| `P3` | Keep `card_data.behavior_profile` clearly documented as authoring / compile-time metadata unless a real runtime consumer is introduced | It has upstream behavior-contract value even though runtime does not read it directly |
| `P3` | Remove or quarantine `power_dynamic` until it has intentional semantics | Currently schema weight without grounded behavior |

## Short Conclusion

The integrated answer is:

- `v3` remains the best variable-level audit.
- Claude's later review improved the severity framing, but one claim was too strong: `Full(primary)` is not fully frozen; it is partially updated through the public-life bridge.
- `spec-implementation-status-and-bugs.md` is valuable, but its strongest bug statements should be tightened in exactly those two places:
  - full-state evolution wording
  - gate-default wording
- The real unresolved problem is architectural:
  - the repo-shipped runtime is `primary`
  - the spec-aligned kernel path is `canary`
  - and PG full-path prompt parity is still missing

Until that is resolved, many behavior-state variables will remain "real in schema, real in limited mode, partially alive in primary, but not uniformly authoritative in the actual product chat path."

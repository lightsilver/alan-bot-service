# Full-Path Variable Audit v3 (Corrected)

Date: 2026-03-31

Supersedes:
- `.worktrees/main-control/docs/full-path-variable-audit-v2-corrected.md`

Status note:
- This file remains the detailed variable matrix.
- The canonical integrated interpretation now lives in `docs/full-path-variable-audit-v4-integrated.md`.
- v4 adds three important clarifications on top of v3:
  1. the repo-shipped env in this workspace currently runs `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE="primary"`
  2. `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` is `true` in `.env.local` and `.env.server`, even though the code default remains `false`
  3. `Full(primary)` is not fully frozen; it still performs partial post-reply state updates through the public-life bridge when side effects are allowed

Post-v3 update note:
- As of the 2026-04-01 Goal 1 semantic pass, the current runtime export reports `51/51` fields as `LIVE` in `reports/goal1-51-field-canonical-matrix-2026-04-01.{json,csv,md}`.
- PG adapter prompt parity has now landed on `main`
- `installed_skills` / `active_scenario` are now prompt-visible in gated `behaviorRuntimeContext` prose, though they still have no dedicated planner / delivery consumer
- `cognitive_modifiers[*]` are now prompt-visible in gated `behaviorRuntimeContext` prose, not purely state-only
- `custom_deltas` schema / prompt / parser are now aligned to `±0.3`
- the canonical production-path decision is now accepted as "keep primary, upgrade incrementally"
- the latest field-by-field runtime export lives in `reports/full-path-field-utilization-2026-04-01.{json,csv,xml}`
- after `40e1b89`, several older "dead/partial" judgments are no longer correct:
  - `xp` now drives `progression_tier` and runtime dialogue/question/narration budgets in `pipeline.ts`
  - `cognitive_modifiers[*]` proposals are now applied in `delivery/commit.ts` and read back in planner logic
  - `trigger_protest` / `trigger_closure` now have limited-planner consumers and are not purely audit-only
  - `attachment_need` / `conflict_reactivity` now affect threshold derivation, and `conflict_reactivity` also affects planner adjustments
  - `power_dynamic` now has prompt/planner consumers, and production placeholder `0/0` relationship disposition rows were backfilled on 2026-04-01
  - `initiative_habit` is now also surfaced in the primary full-path prompt supplement, with production trace evidence after backfill
  - `cognitive_projection` and `behavior_profile` now reach limited S2 on both engine paths, and on 2026-04-01 they were also injected into the primary full-path L3 prompt with production trace evidence

Audit basis:
- `alan-bot-service` current workspace code
- `soulvai2` branch `codex/soulvai-integration`
- v2 document above, re-read and revalidated against code

## Scope

This report answers one question only:

> Along the real `soulvai2` chat path, are the target variables actually used end to end across `card/package -> request runtime -> behavior state -> S1 -> transport`, and if so, are they used in an appropriate way (`read / write / compute / call / inject`)?

This report distinguishes:

- `Full(primary)`: `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=primary`, where the PG adapter stays on the normal full reply path.
- `Limited(canary)`: `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=canary`, where the PG adapter runs limited planner + limited S2.
- `Off`: `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=off`. This disables behavior-kernel entry entirely. The tables below do not treat `off` as the product target state; they describe capability when the kernel is enabled.

Repo-shipped env reality for this workspace snapshot:

- `.env.local` sets `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE="primary"`
- `.env.local` sets `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE="inherit"`
- `.env.local` sets `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true`
- `.env.server` sets the same three values

So the active checked-in runtime posture is `Full(primary)`, not `Limited(canary)`.

Key evidence:

- `src/server/config.ts:138-139`
- `src/behavior/entry-guard.ts:296-303`
- `src/behavior/entry-guard.ts:592-615`

## Real Chat Chain

Authenticated `soulvai2` chat actually runs through:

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

Core evidence:

- `soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts:801-820`
- `soulvai2/src/lib/bot-service-client.ts:538-608`
- `src/server/routes/shared/pg-chat-routes.ts:307-317`
- `src/server/routes/shared/pg-chat-routes.ts:417-422`
- `src/storage/pg/clawti-engine.ts:1109-1137`
- `src/storage/pg/clawti-engine.ts:1778-1793`

## V2 Citation Map

This v3 document explicitly reuses, adapts, or rejects parts of v2.

| V2 section | V3 treatment | Notes |
| --- | --- | --- |
| `Critical Correction: Two Distinct Chains` | Reused and kept | v2 was right that `engine.ts` and `clawti-engine.ts` were conflated in v1. |
| `Corrected Variable Matrix` | Partly reused, heavily revised | v2 fixed many v1 dead-path errors, but still over-generalized from the missing PG `behaviorRuntimeContext`. |
| `Confirmed Dead Variables` | Reused as starting point, refined | `behavior_profile`, `xp`, `attachment_need`, `conflict_reactivity` remain weak/dead. `power_dynamic` is revised to "prompt-exposed in limited S2 but semantically under-connected". |
| `Confirmed Half-Connected Variables` | Reused and expanded | `installed_skills`, `active_scenario`, `trigger_protest`, `trigger_closure` still belong here. |
| `TODO Summary` | Reused and expanded | `PG adapter parity` remains P0. v3 adds env-mode split, doc drift, and side-effect-only personality fields. |
| Claim: "ALL behavior-state prompt effects are non-functional in production" | Rejected | True for `Full(primary)` PG parity, false for `Limited(canary)` because limited S2 prompt consumes runtime state directly. |
| Claim: `cognitive_modifiers[*]` are simply `LIVE` | Refined | They are `LIVE-state`, mainly through `time-sync`, but not fully reply-grounded. |
| Claim: `initiative` / personality fields are generally `OK` | Rejected/refined | `initiative` currently has no runtime consumer; several personality fields are side-effect-only. |

## Decision Rules

Action tags used in the tables:

- `S`: stored/materialized
- `R`: runtime read
- `W`: written back / state mutation
- `C`: computed / derived / scaled
- `I`: prompt injection
- `T`: carried across the boundary only

Status labels:

- `LIVE`: meaningful runtime consumer exists on the main reply path of that mode
- `LIVE-STATE`: state is read/written in real execution, but not well grounded into reply generation
- `SIDE`: affects a side surface such as public-life bridge, not the main reply
- `CARRIED`: produced and transported, but not meaningfully consumed
- `HALF`: partially connected; some consumers exist, but semantics are incomplete
- `DEAD`: no meaningful runtime consumer found

Important rule:

- `T` alone is not enough to count as healthy utilization.
- `I` into a raw JSON snapshot without an actual grounded consumer is weaker than `C` or planner gating.

## High-Level Corrections Beyond v2

1. v2 correctly separated the non-PG host from the PG adapter, but it still overextended that correction and missed the `Limited(canary)` prompt path.
2. `Limited(canary)` does consume behavior state in prompt form through `src/behavior/s2-execution/prompt.ts`, including relationship snapshot, emotional snapshot, threshold summary, await-contract blueprint, and cognitive modifier proposals.
3. The checked-in env for this repo snapshot currently runs `primary`, so all "healthy in limited only" variables should be read as "not healthy in the repo-shipped runtime path".
4. `Full(primary)` is weaker than v3 originally implied, but it is not fully frozen: when public-life side effects are allowed, `clawti-engine.ts` still calls `runBehaviorPublicLifeBridge(...)`, which performs `event_ingestion -> await_contract resolve -> event_processor -> saveState`.
5. `soulvai2` docs currently drift from code. They claim PG `behaviorRuntimeContext` parity already exists, but `clawti-engine.ts` still does not build `__behavior_runtime_context`.
6. Several variables are neither fully dead nor fully healthy. The big examples are `power_dynamic`, `cognitive_modifiers[*]`, and public-life-only personality fields.

## Layer 1: Card / Package

Primary evidence:

- `src/storage/pg/clawti-engine.ts:1260-1375`
- `src/coordinator/pipeline.ts:804-928`
- `src/coordinator/prompt-assembler.ts:289-408`
- `src/coordinator/pipeline.ts:1414-1422`
- `src/card-import/mapper.ts:20-35`
- `src/card-import/mapper.ts:200-216`

| Variable | Actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- |
| `system_prompt` | `S,R,I` | LIVE | LIVE | Healthy | Injected at L1 by `assemble()`. |
| `post_history_instructions` | `S,R,I` | LIVE | LIVE | Healthy | Actual field name is `post_history_instructions`. |
| `mes_example` | `S,R,I` | LIVE | LIVE | Healthy | Injected at L2 after truncation. |
| `output_style` | `S,R,C` | LIVE | LIVE | Healthy | Gates quality block, guard text, banned-word text, ending rules. |
| `custom_emotions` | `S,R,C` | LIVE | LIVE | Healthy | Read from `behavioral_engine.custom_emotions`, passed into S1, then projected. |
| `card_data.behavior_profile` | `S` | AUTHORING_METADATA_ONLY | AUTHORING_METADATA_ONLY | Upstream/compile-time metadata | Used by behavior-contract generation, but not by runtime consumers. Keep as authoring metadata unless a real runtime consumer is added. |

## Layer 2: Request Runtime

Production request creation evidence:

- `soulvai2/src/lib/vibe-chat-runtime-context.ts:55-159`
- `soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts:801-820`

Alan consumers:

- `src/coordinator/pipeline.ts:135-145`
- `src/coordinator/pipeline.ts:210-240`
- `src/coordinator/pipeline.ts:874-928`

| Variable | soulvai2 actions | Alan actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- | --- |
| `effective_level` | `C,T` | `R,C,I` | LIVE | LIVE | Healthy | Shapes early-contact contract and runtime relationship guidance. |
| `warmth_boosted` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Directly gates early-contact behavior. |
| `intensity` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Scales emotion deltas. |
| `resilience` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Scales negative deltas and half-life recovery. |
| `expressiveness` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Delivery mode and budget control. |
| `restraint` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Question and narration budget control. |
| `installed_skills` | `C,T` | none | CARRIED | CARRIED | Not actually used | Present in `relationship_context` and `request_behavior_overlay`, but no PG adapter consumer. |
| `active_scenario` | `C,T` | none | CARRIED | CARRIED | Not actually used | Same as `installed_skills`. |
| `xp` | `C,T` | weak `R` only | CARRIED | CARRIED | Under-connected | Read into relationship object fallback shape, then dropped. |
| `level` | `C,T` | `R,C` | LIVE | LIVE | Healthy | Fallback for `effective_level`. |

## Layer 3A: Relationship Profile and Personality Profile

Relationship update and gating evidence:

- `src/behavior/event-processor/index.ts:81-118`
- `src/behavior/state/threshold-overrides.ts:24-68`
- `src/behavior/planner/index.ts:150-170`
- `src/behavior/planner/index.ts:270-285`
- `src/behavior/planner/index.ts:1112-1172`
- `src/server/behavior-kernel-limited-decision-basis.ts:126-210`
- `src/behavior/s2-execution/prompt.ts:163-215`
- `src/behavior/s2-execution/prompt.ts:405-418`

Public-life side-effect evidence:

- `src/server/behavior-public-life-bridge.ts:196-205`

| Variable | Actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- |
| `relationship_profile.trust_score` | `R,W,C,I` | NONE on main reply | LIVE | Healthy in limited only | Used by event processor, threshold overrides, planner, decision basis, and limited S2 prompt snapshot. |
| `relationship_profile.familiarity_score` | `R,I` | NONE | LIVE | Healthy in limited only | Real planner/basis consumer exists. |
| `relationship_profile.attachment_score` | `R,I` | NONE | LIVE | Healthy in limited only | Real planner/basis consumer exists. |
| `relationship_profile.safety_score` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Strong consumer set exists. |
| `relationship_profile.initiative_habit` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | v1 calling this dead was wrong. |
| `relationship_profile.rupture_load` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Used across planner, decision basis, threshold manager, public safety. |
| `relationship_profile.power_dynamic` | `S` in state, weak `I` via snapshot | NONE | HALF | Under-connected | No real planner rule or behavior semantic; at best it leaks into limited prompt snapshot. |
| `personality_profile.initiative` | `S` only | DEAD | DEAD | Dead | No runtime consumer found. |
| `personality_profile.inhibition` | `R` in public-life bridge | SIDE | SIDE | Side-surface only | Does not shape main reply. |
| `personality_profile.expressivity` | `R` in public-life bridge | SIDE | SIDE | Side-surface only | Distinct from request-runtime `expressiveness`. |
| `personality_profile.boundary_sensitivity` | `R` in public-life bridge | SIDE | SIDE | Side-surface only | Does not shape main reply. |
| `personality_profile.attachment_need` | `S` only | DEAD | DEAD | Dead | No runtime consumer found. |
| `personality_profile.conflict_reactivity` | `S` only | DEAD | DEAD | Dead | No runtime consumer found. |

## Layer 3B: Goal Stack, Emotion State, Cognitive Modifiers, Thresholds, Await Contract

Evidence:

- `src/behavior/state/turn-goals.ts:6-48`
- `src/behavior/planner/index.ts:161-166`
- `src/behavior/time-sync/index.ts:29-90`
- `src/behavior/s2-execution/prompt.ts:405-418`
- `src/behavior/s2-execution/prompt.ts:446-456`
- `src/server/behavior-kernel-limited-entry.ts:104-138`
- `src/storage/pg/clawti-engine.ts:2305-2315`

| Variable | Actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- |
| `goal_stack.turn_goals` | `R,W,C` | NONE | LIVE | Healthy in limited only | Refreshed and consumed by planner/finalizer. |
| `goal_stack.domain_goals` | `R` | NONE | LIVE | Healthy in limited only | Proposal prerequisite. |
| `goal_stack.character_goals` | `R` | NONE | LIVE | Healthy in limited only | Proposal prerequisite. |
| `current_emotion_state.valence` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Updated by event processor and time sync, exposed to limited S2 prompt. |
| `current_emotion_state.arousal` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Same. |
| `current_emotion_state.sparse_tags.*` | `R,W,C,I` | NONE | LIVE | Healthy but uneven | `anxiety` and `hurt` have strong rules; many other tags are mostly carried in snapshots. |
| `cognitive_modifiers[*]` | `R,W,C` | NONE | LIVE-STATE | Live state, not fully reply-grounded | Real read/write exists in `time-sync`, but it is not yet a stable main-reply semantic input. |
| `threshold_overrides.trigger_initiative` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Real planner consumer. |
| `threshold_overrides.trigger_repair` | `R,W,C,I` | NONE | LIVE | Healthy in limited only | Real planner consumer. |
| `threshold_overrides.trigger_protest` | `W,C,I` | NONE | HALF | Half-connected | Computed and summarized, but no act-rule gate. |
| `threshold_overrides.trigger_closure` | `W,C,I` | NONE | HALF | Half-connected | Computed and summarized, but no act-rule gate. |
| `await_contract` | `R,W,C` | NONE | LIVE | Healthy in limited only | Real manager/planner/delivery-commit consumer chain exists. Main full-path prompt parity still missing. |

Important nuance for the `Full(primary)` column above:

- `NONE` here means "no intended main reply-path consumer in the primary full path"
- it does not mean "no post-turn mutation anywhere"
- with `primary + inherit`, the public-life bridge can still perform partial post-reply state writes

## Layer 4: S1 Output

Evidence:

- `src/coordinator/pipeline.ts:500-520`
- `src/coordinator/pipeline.ts:632-646`
- `src/coordinator/pipeline.ts:764-770`
- `src/coordinator/pipeline.ts:1693-1702`
- `src/server/behavior-kernel-limited-s1-adapter.ts:13-20`
- `src/server/behavior-kernel-limited-s1-adapter.ts:150-160`

| Variable | Actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- |
| `emotional_interpretation` | `R,C,W` | LIVE | LIVE | Healthy | Drives emotion-state merge. |
| `custom_deltas` | `R,C,W` | LIVE | LIVE | Healthy | Projected into custom emotion profile and core emotion state. |
| `wi_expansion` | `R,C,I` | LIVE | LIVE | Healthy | Validated against known WI IDs before prompt injection. |
| `memory_consolidation` | `R,C` | LIVE | LIVE | Healthy | Produces `update_memory` actions. |
| `social_actions` | `R,C` | LIVE | LIVE | Healthy | Produces post/comment/like actions. |
| `cognitive_projection` | `R,C` | SIDE | LIVE | Limited-only main consumer | Used by limited S1 adapter for meaning/intent, not by the PG full prompt path. |
| `event_classification.importance` | `R,C` | LIVE | LIVE | Healthy | Used in impulse calculation and thresholding. |

## Layer 5: Transport

Evidence:

- `src/server/routes/shared/pg-chat-routes.ts:417-440`
- `src/server/routes/shared/pg-chat-routes.ts:540-620`

| Variable | Actions | Full(primary) | Limited(canary) | Current judgment | Notes / TODO |
| --- | --- | --- | --- | --- | --- |
| `display_segments` | `R,C,T` | LIVE | LIVE | Healthy transport | Correctly parsed and returned to app/UI. |
| `chunk streaming` | `T` | LIVE | LIVE | Healthy transport | SSE stream carries `text_delta`. |
| `first visible token` | `C` | LIVE | LIVE | Healthy metric, minor bias | Still text-delta-biased when first visible chunk is not a text delta. |

## Cross-Cutting Findings

### 1. PG adapter parity is still the main P0

`soulvai2` already sends:

- `relationship_context`
- `emotion_dials`
- `request_behavior_overlay`

But the PG adapter still does not build:

- `buildFullPathContextSnapshot(...)`
- `buildBehaviorRuntimePromptContext(...)`
- `metadata.__behavior_runtime_context`

That means `Full(primary)` is still missing the intended behavior-state prompt contract parity that the non-PG host has.

Evidence:

- `soulvai2/src/lib/vibe-chat-runtime-context.ts:143-156`
- `soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts:812-820`
- `src/server/engine.ts:852-872`
- `src/storage/pg/clawti-engine.ts:1500-1539`
- `src/coordinator/pipeline.ts:925-927`

### 2. v2 was right to split chains, but wrong to flatten modes

v2 correctly fixed the `engine.ts` vs `clawti-engine.ts` confusion from v1.

However, v2 still over-generalized:

- it treated the missing PG `behaviorRuntimeContext` as if all behavior-state prompt effects were absent in every production mode
- but `Limited(canary)` does have a real prompt consumer in `src/behavior/s2-execution/prompt.ts`

### 3. `installed_skills` and `active_scenario` are still transport without runtime semantics

The `soulvai2` caller is doing the work to fetch and send them, but the PG runtime does not turn them into:

- planner logic
- reply-grounding logic
- prompt contract injection
- side-effect behavior

Right now they are best described as "carried, not consumed".

### 4. `cognitive_modifiers[*]` are live state, but not yet healthy full-path semantics

This field should not be called dead anymore.

But it also should not be called fully healthy:

- it is decayed and can be added during await-contract breach
- yet it is not clearly grounded into main reply behavior in the normal PG full path

Current best classification: `LIVE-STATE`.

Priority note after additional review:

- this is better treated as a `P2` design / convergence item, not a `P1` correctness bug

### 5. `power_dynamic` is not fully dead, but it is not healthy either

It is not consumed by planner or event processor.

In `Limited(canary)`, it can still leak into the relationship snapshot prompt because that prompt dumps the whole `relationship_profile` object. That is weaker than having a real rule or state machine consumer.

Current best classification in v3 remains `HALF`, but the stricter v4 interpretation is closer to `DEAD-EXPOSED`.

### 6. Several personality fields are side-effect-only rather than reply-driving

`inhibition`, `expressivity`, and `boundary_sensitivity` do feed `public-life` dispatch modulation, but they do not currently shape the main reply path.

That means:

- they are not dead
- but they are also not healthy full-path chat variables

### 7. `soulvai2` docs currently drift from code

The following documentation claims are ahead of the actual implementation:

- `installed_skills` and `active_scenario` already entering PG `behaviorRuntimeContext`
- PG adapter already building full-path prompt context parity
- `cognitive_modifiers` summary already reaching PG prompt context

Evidence of drift:

- `soulvai2/INTEGRATION-GUIDE.md:64-67`
- `soulvai2/ARCHITECTURE.md:117-121`

## Final Layer Verdict

| Layer | Verdict |
| --- | --- |
| `card/package` | Mostly healthy, with `card_data.behavior_profile` remaining authoring/compile-time metadata rather than a runtime field |
| `request runtime` | Healthy for relationship and dial fields; weak for `installed_skills`, `active_scenario`, `xp` |
| `behavior state` | Mode-dependent and not fully healthy; `Limited(canary)` is materially ahead of `Full(primary)` |
| `S1` | Mostly healthy |
| `transport` | Healthy, but transport alone does not count as behavior utilization |

## Priority TODO

| Priority | Item | Why |
| --- | --- | --- |
| `P0` | Add PG adapter parity in `src/storage/pg/clawti-engine.ts` for `buildFullPathContextSnapshot` + `buildBehaviorRuntimePromptContext` | `Full(primary)` still lacks behavior-state prompt convergence |
| `P0` | Correct `soulvai2` docs that currently claim PG parity already exists | Prevent future audits from trusting a non-existent runtime path |
| `P1` | Decide whether `installed_skills` and `active_scenario` should become planner/reply inputs or remain trace-only | They are currently carried but not consumed |
| `P1` | Either wire `xp` into relationship logic or remove it from the runtime overlay | Presently under-connected |
| `P2` | Decide whether `cognitive_modifiers[*]` should become reply-grounded inputs or remain state-only | Current semantics are incomplete |
| `P3` | Clarify `power_dynamic` semantics; either add real consumers or stop exposing it as if it mattered | Current state is prompt leakage without grounded behavior rules |
| `P2` | Wire `trigger_protest` and `trigger_closure` into planner rules or demote them to audit-only | Computed but not fully decision-active |
| `P2` | Add real consumers for `personality_profile.initiative`, `attachment_need`, `conflict_reactivity` or remove them | These fields currently do not justify their runtime footprint |
| `P3` | Keep `card_data.behavior_profile` clearly documented as authoring/compile-time metadata unless a real runtime consumer is introduced | It is not a direct runtime field, but it does have upstream generation value |

## Short Conclusion

The final corrected answer is:

- No, the target variables are not all "well utilized" across the real full path.
- `v2` was materially better than `v1`, but still not final.
- The biggest remaining truth is mode split:
  - `Full(primary)` still lacks PG prompt-context parity for behavior state.
  - `Limited(canary)` already consumes much more behavior state than v2 allowed for.
- The remaining weak points are not just dead fields; they are also "carried but not consumed", "state-only", and "side-effect-only" variables that still need design decisions.

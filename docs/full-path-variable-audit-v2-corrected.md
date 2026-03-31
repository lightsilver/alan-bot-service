# Full-Path Variable Utilization Audit v2 (Corrected)

Date: 2026-03-31
Corrects: v1 audit which conflated engine.ts (non-PG host) with the real soulvai2 production chain

## Critical Correction: Two Distinct Chains

The v1 audit mixed up two separate code paths:

```
PRODUCTION CHAIN (soulvai2 → PG adapter):
  soulvai2/chat route → pg-chat-routes.ts:307 → clawti-engine.ts:1109 → pipeline.run
  clawti-engine.ts does NOT build __behavior_runtime_context
  clawti-engine.ts does NOT build FullPathContextSnapshot
  → behaviorRuntimeContext is NEVER injected in the production chain

NON-PG HOST CHAIN (engine.ts — local/debug only):
  engine.ts:852 → buildFullPathContextSnapshot → buildBehaviorRuntimePromptContext
  → sets metadata.__behavior_runtime_context
  → pipeline.ts:925 reads it (only if already present in metadata)
  → This path is NOT used by soulvai2 production
```

**Consequence**: Any variable whose "Prompt Effect = YES" was based on `buildBehaviorRuntimePromptContext` (in `full-path-context.ts`) is NOT actually reaching the production prompt. This includes the conditional prose supplement for `trust_score < 40`, `rupture_load >= 12`, `turn_goals`, `await_contract`, `expressivity >= 65`, `sparse_tags >= 15`, and `threshold_overrides`.

## Corrected Variable Matrix

### Layer 1: Card / Package

| Variable | Production Chain | Status | Notes |
|----------|-----------------|--------|-------|
| `system_prompt` | READ by pipeline.ts, injected L1 via assemble() | **LIVE** | Works identically in both chains |
| `post_history_instructions` | READ by pipeline.ts, injected L4 via assemble() | **LIVE** | Works identically |
| `mes_example` | READ by pipeline.ts, injected L2 via assemble() | **LIVE** | Works identically |
| `output_style` | READ by pipeline.ts, gates quality/guard/ending rules | **LIVE** | Works identically |
| `custom_emotions` | READ by pipeline.ts, passed to S1, projected to core deltas | **LIVE** | Works identically |
| `behavior_profile` | Stored in card extensions but never read by pipeline.ts | **DEAD in pipeline** | Behavior routing goes through WI entries + modified PHI instead |

### Layer 2: Request Runtime

| Variable | Production Chain (PG) | Non-PG Host | Status | Correction from v1 |
|----------|----------------------|-------------|--------|-------------------|
| `effective_level` | READ by pipeline.ts:220, execution branch (early-contact) + Turn Runtime Contract prose | Same | **LIVE** | Correct in v1 |
| `warmth_boosted` | READ by pipeline.ts:221, execution branch | Same | **LIVE** | Correct in v1 |
| `intensity` | READ by pipeline.ts:127, emotion dial scaling | Same | **LIVE** | Correct in v1 |
| `resilience` | READ by pipeline.ts:128, negative delta + half-life scaling | Same | **LIVE** | Correct in v1 |
| `expressiveness` | READ by pipeline.ts:129, delivery mode + dialogue contract | Same | **LIVE** | Correct in v1 |
| `restraint` | READ by pipeline.ts:130, delivery mode + question budget | Same | **LIVE** | Correct in v1 |
| `installed_skills` | NOT in production PG chain at all. In non-PG host: trace-only (explicitly excluded from prompt at full-path-context.ts:81) | Trace-only | **NOT CONNECTED** | v1 said "prompt-only (gated)" — WRONG. They are excluded from prompt even when gated. |
| `active_scenario` | NOT in production PG chain at all. In non-PG host: trace-only | Trace-only | **NOT CONNECTED** | Same correction as installed_skills |
| `xp` | READ into object at pipeline.ts:216 but never used downstream | Same | **DEAD** | Correct in v1 |
| `level` | READ by pipeline.ts:219, fallback for effective_level | Same | **LIVE** | Correct in v1 |

### Layer 3: Behavior State

**Critical correction**: v1 said many variables were "dead" because they weren't consumed in `Pipeline.run` directly. But the limited/behavior-kernel path IS part of the production flow. Variables consumed by the planner, decision-basis, time-sync, or S2-execution modules are LIVE, not dead.

| Variable | Full-Path Pipeline.run | Limited/Behavior Kernel | Time-Sync / State | Status | Correction from v1 |
|----------|----------------------|------------------------|-------------------|--------|-------------------|
| `trust_score` | NOT in production prompt (no behaviorRuntimeContext in PG chain) | YES — planner safety gates, threshold-overrides | Updated by event-processor | **LIVE (limited path)** | v1 said "Prompt YES" — wrong for production |
| `rupture_load` | NOT in production prompt | YES — blocks outing >20, initiative override, turn-goals | Updated by event-processor | **LIVE (limited path)** | Same correction |
| `familiarity_score` | Not in Pipeline.run | YES — used in limited decision-basis:126 for relationship depth gates | Maintained | **LIVE (limited path)** | v1 said "averaging helper only" — WRONG, actively gated |
| `safety_score` | Not in Pipeline.run | YES — planner safety gate, threshold calculations | Updated by event-processor | **LIVE (limited path)** | Correct direction in v1 |
| `attachment_score` | Not in Pipeline.run | YES — used in limited decision-basis:126 for relationship depth gates | Maintained | **LIVE (limited path)** | v1 said "averaging only" — WRONG, actively gated |
| `initiative_habit` | Not in Pipeline.run | YES — limited decision-basis:172, planner/index.ts:270 | Updated by event-processor | **LIVE (limited path)** | v1 said "DEAD PATH" — WRONG |
| `power_dynamic` | Not in Pipeline.run | Not observed in limited path either | Initialized only | **DEAD** | Correct in v1 |
| `expressivity` | Not in Pipeline.run | YES — s2-execution prose rules, public-life bridge | Initialized | **LIVE (limited path)** | Correct direction |
| `initiative` | Not in Pipeline.run | Character compilation profile | Initialized | **OK** | Correct |
| `inhibition` | Not in Pipeline.run | Public-life bridge context | Initialized | **OK** | Correct |
| `attachment_need` | Not in Pipeline.run | Not observed in limited/planner code | Initialized | **DEAD** | Correct in v1 |
| `boundary_sensitivity` | Not in Pipeline.run | Public-life bridge context | Initialized | **OK** | Correct |
| `conflict_reactivity` | Not in Pipeline.run | Not observed in limited/planner code | Initialized | **DEAD** | Correct in v1 |
| `goal_stack.turn_goals` | Not in production prompt | YES — planner outing gate, finalizeTurnGoals | Refreshed per turn | **LIVE (limited path)** | v1 direction correct |
| `goal_stack.domain_goals` | Not in production prompt | YES — prerequisite for proposals | Initialized | **LIVE (limited path)** | Correct |
| `goal_stack.character_goals` | Not in production prompt | YES — outing proposal gate | Initialized | **LIVE (limited path)** | Correct |
| `valence` | Not in Pipeline.run | YES — time-sync decay, breach state | Updated by time-sync | **LIVE (time-sync)** | v1 said "stored, not consumed" — WRONG |
| `arousal` | Not in Pipeline.run | YES — time-sync decay, breach state | Updated by time-sync | **LIVE (time-sync)** | v1 said "stored, not consumed" — WRONG |
| `sparse_tags` | Not in production prompt | YES — threshold-overrides (anxiety/hurt thresholds), time-sync | Updated by event-processor + time-sync | **LIVE (limited + time-sync)** | v1 missed time-sync path |
| `cognitive_modifiers[*]` | Not in Pipeline.run | YES — time-sync decay affects breach state (time-sync/index.ts:36); planner materializes them | Committed + decayed | **LIVE (time-sync)** | v1 said "DEAD PATH, never read back" — WRONG, time-sync reads and decays them |
| `threshold_overrides.trigger_initiative` | Not in production prompt | YES — planner outing/question thresholds (planner:155, planner:1325) | Refreshed per turn | **LIVE** | Correct in v1 |
| `threshold_overrides.trigger_repair` | Not in production prompt | YES — planner repair rules (planner:1116, planner:1162) | Refreshed per turn | **LIVE** | v1 said "computed but never consumed" — WRONG |
| `threshold_overrides.trigger_protest` | Not in production prompt | Computed, enters audit/prompt prose but no act-rule gate yet | Refreshed per turn | **HALF-CONNECTED** | v1 roughly correct but imprecise |
| `threshold_overrides.trigger_closure` | Not in production prompt | Computed, enters audit/prompt prose but no act-rule gate yet | Refreshed per turn | **HALF-CONNECTED** | v1 roughly correct but imprecise |
| `await_contract` | Not in production prompt | YES — planner blocks high-urgency repeats, delivery commit transitions | Managed by await-contract manager | **LIVE (limited path)** | v1 direction correct |

### Layer 4: S1 Output

| Variable | Production Chain | Status | Correction from v1 |
|----------|-----------------|--------|-------------------|
| `emotional_interpretation` | Dial-adjusted merge → emotion state update | **LIVE** | Correct |
| `custom_deltas` | Sanitize → profile gain → core projection | **LIVE** | Correct |
| `impulse_narrative` | Sanitized → IMPULSE.md → replayed next turn | **LIVE** | Correct |
| `wi_expansion` | Validated → WI activation → S2 prompt (L3) | **LIVE** | Correct |
| `memory_consolidation` | Boolean gate → update_memory action | **LIVE** | Correct |
| `social_actions` | post/react → action creation | **LIVE** | Correct |
| `event_classification.importance` | Impulse signal → firing threshold | **LIVE** | Correct |
| `cognitive_projection` | Used by limited S1 adapter for meaning/intent (behavior-kernel-limited-s1-adapter.ts:13, :150) | **LIVE (limited path)** | v1 said "trace-only, unused" — WRONG |

### Layer 5: Transport

| Variable | Production Chain | Status | Correction from v1 |
|----------|-----------------|--------|-------------------|
| `display_segments` | S2 reply → parser → normalize → VibeMessage → UI | **LIVE** | Correct |
| `chunk streaming` | System2 stream → buffer → SSE → client | **LIVE** | Correct |
| `first visible token` | text_delta → TTFT metric → state transition | **LIVE** | Correct |

## Summary of v1 Errors

| Variable | v1 Said | Reality | Root Cause of Error |
|----------|---------|---------|-------------------|
| `installed_skills` | "prompt-only (gated)" | NOT connected to production; trace-only even in non-PG host (explicitly excluded from prompt) | Mixed chains + missed exclusion at full-path-context.ts:81 |
| `active_scenario` | "prompt-only (gated)" | Same as above | Same |
| `initiative_habit` | "DEAD PATH — written never read" | LIVE in limited decision-basis:172, planner:270 | Only checked Pipeline.run, ignored limited kernel path |
| `familiarity_score` | "averaging helper only" | LIVE in limited decision-basis:126 | Same |
| `attachment_score` | "averaging only" | LIVE in limited decision-basis:126 | Same |
| `valence` | "stored, not consumed" | LIVE in time-sync decay + breach | Ignored time-sync module |
| `arousal` | "stored, not consumed" | LIVE in time-sync decay + breach | Same |
| `cognitive_modifiers[*]` | "DEAD PATH — computed, stored, never read" | LIVE in time-sync:36 decay + breach state | Same |
| `cognitive_projection` | "trace-only, unused in Pipeline.run" | LIVE in limited-s1-adapter:13, :150 for meaning/intent | Ignored limited S1 adapter |
| `trigger_repair` | "computed but never consumed" | LIVE in planner:1116, :1162 repair rules | Only checked trigger_initiative |
| `trust_score` (prompt) | "Prompt YES — emitted when <40" | NOT in production prompt (PG chain has no behaviorRuntimeContext) | Mixed PG chain with non-PG host |
| `rupture_load` (prompt) | "Prompt YES — emitted when ≥12" | Same — not in production prompt | Same |

## Confirmed Dead Variables (After Correction)

Only these variables are genuinely dead across ALL paths:

| Variable | Evidence |
|----------|---------|
| `card_data.behavior_profile` | Stored in extensions, never read by pipeline or limited kernel. Behavior routing goes via WI entries + PHI. |
| `xp` | Produced by soulvai2, read at pipeline.ts:216, but never used in any downstream logic. |
| `power_dynamic` | Defined in RuntimeState type, initialized at bootstrap, never read by any module. |
| `attachment_need` | Defined in RuntimeState type, initialized at bootstrap, never read by any module. |
| `conflict_reactivity` | Defined in RuntimeState type, initialized at bootstrap, never read by any module. |

## Confirmed Half-Connected Variables

| Variable | Evidence |
|----------|---------|
| `installed_skills` | Produced by soulvai2 DB query, packaged in request_behavior_overlay, but: (1) PG chain never builds context snapshot, (2) even non-PG host explicitly excludes from prompt. Trace-only. |
| `active_scenario` | Same as installed_skills. |
| `trigger_protest` | Computed by threshold-overrides, enters audit prose, but no act-rule gate in planner. |
| `trigger_closure` | Same as trigger_protest. |

## TODO Summary

| Priority | Item | Why |
|----------|------|-----|
| P0 | **PG adapter parity**: `clawti-engine.ts` needs the same `buildFullPathContextSnapshot` + `buildBehaviorRuntimePromptContext` plumbing that `engine.ts` has | Without this, ALL behavior-state prompt effects are non-functional in production |
| P1 | **installed_skills / active_scenario**: decide whether to wire into execution logic or keep trace-only | Currently fetched from DB but reach nothing |
| P1 | **xp**: remove from metadata or wire to logic | Dead on consumer side |
| P2 | **power_dynamic / attachment_need / conflict_reactivity**: remove from RuntimeState or implement | Structural dead weight |
| P2 | **trigger_protest / trigger_closure**: wire into planner act-rules or document as audit-only | Computed but unused in decisions |
| P3 | **behavior_profile**: remove from CardData or document as metadata-only | Never read by runtime |

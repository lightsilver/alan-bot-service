# Full-Path Variable Utilization Audit

Date: 2026-03-31

## Scope

This audit is only about the real production normal-chat path:

```text
/soulvai2/chat
-> createPgChatRoutes
-> MessageInbox
-> AlanBotEngine / ClawtiEngine
-> coordinator/Pipeline.run
```

It explicitly excludes:

- front-end reveal pacing
- timestamp rendering
- `display_segments` parser / rendering issues

Those are separate transport/display concerns and should not be mixed into the variable-utilization audit.

## Canonical Location

This file is the canonical audit document and lives in `alan-bot-service`.

Any duplicate copy in `soulvai2` should be treated as a pointer only, not as a second source of truth.

## Evidence Freshness

All line references in this audit are snapshot references for the current code state.

That means:

1. they are valid evidence for the audit revision that produced this document
2. they are expected to drift after implementation changes
3. any implementation batch that touches the cited files must refresh the line references before closing the audit

## Product-Critical Finding

Production normal chat currently runs with:

- `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE="primary"`
- `kernel_entry.entry_mode = "full"`

Therefore, variables that only affect limited-entry / behavior-runtime / behavior-s2 paths are not sufficient to change the real production behavior of normal `soulvai2` chat.

Evidence:

- `src/behavior/entry-guard.ts:606-622`

## Variable Surface Declared By Alan Docs

Per `docs/debug/specs/alan-behavior-engine-dev-spec.md`, the intended behavior/runtime state includes:

- `relationship_profile.*`
- `personality_profile.*`
- `goal_stack.*`
- `current_emotion_state.*`
- `cognitive_modifiers[*]`
- `threshold_overrides.*`
- `await_contract`

Per `docs/API-REFERENCE.md` and `docs/CARD-GENERATION-GUIDE.md`, the package/runtime surface also includes:

- `card_data.behavior_profile`
- `card_data.post_history_instructions`
- `card_data.system_prompt`
- `card_data.mes_example`
- `card_data.behavioral_engine`
- canonical `behavior:*` WI

Per current product-side request overlay, `soulvai2` may additionally provide:

- `relationship_context.*`
- `emotion_dials.*`

## Utilization Matrix

### A. Fully Used In Production Full Path

| Variable / Group | Status | Code Evidence |
| --- | --- | --- |
| `card_data.system_prompt` | fully used | `src/coordinator/prompt-assembler.ts:296-305` |
| `card_data.post_history_instructions` | fully used | `src/coordinator/pipeline.ts:850-858`, `src/coordinator/prompt-assembler.ts:394-412` |
| `card_data.mes_example` | fully used | `src/coordinator/pipeline.ts:845-849`, `src/coordinator/prompt-assembler.ts:311-319` |
| `card_data.output_style` | fully used | `src/coordinator/pipeline.ts:810-824` |
| `behavioral_engine.custom_emotions` | fully used | `src/coordinator/pipeline.ts:567-583`, `src/coordinator/pipeline.ts:1412-1444` |
| `System1.emotional_interpretation` | fully used | `src/coordinator/pipeline.ts:585-598` |
| `System1.custom_deltas` | fully used | `src/coordinator/pipeline.ts:569-576` |
| `System1.impulse_narrative` | fully used | `src/coordinator/pipeline.ts:528-565`, `src/coordinator/pipeline.ts:713-716` |
| `System1.wi_expansion` | fully used | `src/coordinator/pipeline.ts:764-785` |
| `System1.memory_consolidation` | fully used | `src/coordinator/pipeline.ts:632-639` |
| `System1.social_actions` | fully used | `src/coordinator/pipeline.ts:641-666` |

### B. Partially Used In Production Full Path

| Variable / Group | Status | Code Evidence |
| --- | --- | --- |
| `System1.event_classification.importance` | partially used | `src/coordinator/pipeline.ts:668-678` |
| `System1.cognitive_projection` | trace-side / weak downstream use | carried through `system1_output_raw` in `src/coordinator/pipeline.ts:1124-1143`, but no strong execution branch in `Pipeline.run` |
| `relationship_context.effective_level` | partially used | `src/coordinator/pipeline.ts:209-261`, `src/coordinator/prompt-assembler.ts:296-305` |
| `relationship_context.warmth_boosted` | partially used | `src/coordinator/pipeline.ts:209-261` |
| `emotion_dials.intensity` | partially used | `src/coordinator/pipeline.ts:584-598` |
| `emotion_dials.resilience` | partially used | `src/coordinator/pipeline.ts:584-598` |
| `emotion_dials.expressiveness` | partially used | `src/coordinator/pipeline.ts:223-261`, `src/coordinator/pipeline.ts:1107-1114` |
| `emotion_dials.restraint` | partially used | `src/coordinator/pipeline.ts:223-261`, `src/coordinator/pipeline.ts:623-630`, `src/coordinator/pipeline.ts:1107-1114` |

Important constraint:

- These request-scoped fields still do not exist as first-class fields inside the canonical behavior runtime state used by normal `full path`.
- They currently influence `full path` through an adapter layer inside `src/coordinator/pipeline.ts`.

### C. Prompt-Only In Production Full Path

| Variable / Group | Status | Code Evidence |
| --- | --- | --- |
| `relationship_context.level / xp` | prompt-only | `src/coordinator/pipeline.ts:209-261` |
| `relationship_context.installed_skills` | request-present but not consumed in full path | produced in `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.ts:52-64`, but not read in `src/coordinator/pipeline.ts:209-261` |
| `relationship_context.active_scenario` | request-present but not consumed in full path | produced in `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.ts:52-64`, but not read in `src/coordinator/pipeline.ts:209-261` |

### D. Stored, But Not Truly Used By Production Full Path

| Variable / Group | Status | Code Evidence |
| --- | --- | --- |
| `card_data.behavior_profile` | stored-not-used in full path | documented in `docs/API-REFERENCE.md:391`, but no direct read in `src/coordinator/pipeline.ts` |
| canonical `behavior:*` WI | used-via-generic-WI, not behavior-specific | generic WI activation runs in `src/coordinator/pipeline.ts:764-785`, but `Pipeline.run` does not recognize behavior WI as a separate contract surface |
| `behavioral_engine` beyond custom emotion slices | selective use only | full path reads selected slices, not the whole authored contract |

### E. Spec-Level Runtime State Variables Not Yet Primary Full-Path Inputs

| Variable / Group | Status | Code Evidence |
| --- | --- | --- |
| `relationship_profile.*` | limited/runtime-state path only | read in `src/behavior/s2-execution/prompt.ts:163-205`, not as a first-class full-path input |
| `personality_profile.*` | limited/runtime-state path only | present in runtime-state schema, but no direct full-path consumption in `src/coordinator/pipeline.ts` |
| `goal_stack.*` | limited/runtime-state path only | used in behavior-runtime paths, not as a first-class full-path input |
| `current_emotion_state.*` | split from full-path legacy emotion model | spec variable exists, but full path still uses `EmotionSnapshot.current` |
| `cognitive_modifiers[*]` | limited/runtime-state path only | no first-class full-path consumption |
| `threshold_overrides.*` | limited/runtime-state path only | `src/behavior/s2-execution/prompt.ts:208-215`, not a first-class full-path input |
| `await_contract` | limited/runtime-state path only | `src/server/behavior-kernel-limited-entry.ts:108-109`, not a first-class full-path input |

## Root Cause

This is not a single missing-field bug. It is a split-architecture bug.

### Why 1

Why do fields like `relationship_context / effective_level / emotion_dials` look present but fail to fully affect normal chat?

- Because production normal chat runs through `full path`, not limited entry.

### Why 2

Why does `full path` not consume the same rich state as the behavior runtime?

- Because `full path` is still an older pipeline centered on:
  - static `card_data`
  - raw `System1Output`
  - prompt assembly
  - S2 generation

### Why 3

Why do many runtime variables exist in docs/storage/design but not in `full path`?

- Because the behavior-kernel runtime state model and the legacy/full chat pipeline evolved in parallel.

### Why 4

Why was this not caught earlier?

- There was no canonical utilization audit proving which variables are:
  - actually used in `full path`
  - prompt-only
  - limited/runtime-only
  - stored-but-dead in the production main path

### Why 5

Why did fixes drift into the wrong layer?

- Because the system exposed similar concepts in multiple layers with no single “consumption truth” document and no regression asserting that a doc-declared first-class variable had become a real production main-path input.

## Design Constraint

Do **not** “solve” this by muting or degrading the production normal-chat path.

The correct direction is:

1. Keep `full path` as the real production contract until architecture explicitly changes.
2. Add a `full-path runtime contract adapter` that converts request-scoped and card-scoped inputs into explicit execution knobs.
3. Treat behavior-runtime-state convergence as a separate project, not something to imply is already done.

## Companion Plan

Implementation companion:

- `docs/plans/2026-03-31-full-path-runtime-convergence-implementation-plan.md`

If this audit and the implementation plan ever disagree, this audit is the source of truth for current-state classification and scope.

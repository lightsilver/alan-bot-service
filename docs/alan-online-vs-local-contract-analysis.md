# Alan Online vs Local Contract Analysis

Date: 2026-04-02

Source file under inspection:
- `/home/jehuty/下载/field-contract-matrix-2026-04-02.raw.json`

Repo under comparison:
- `/media/jehuty/4A20C54820C53BA7/openclawVPS/alan`

## Executive Summary

The inspected JSON is not a direct Alan Engine request payload example.

It is an audit/witness artifact produced after a run, showing which fields were read, consumed, computed, and written across several layers:

- `request-runtime`
- `card/package`
- `S1`
- `behavior-state`
- `transport`

By contrast, the local Alan Engine's canonical request contract is centered around:

- `message`
- `workspace_key`
- `character_id`
- `user_id`
- `domain_profile`
- `response_locale`
- `goalContext`
- `session_id`

So the main difference is not that the online version is "a different engine", but that the inspected file sits one layer above and one layer after the local engine:

```text
online product wrapper / field-audit layer
-> normalized runtime overlay
-> Alan kernel
-> audit witness export
```

while the repo documents and implements the canonical ingress/API contract of Alan itself.

## What The Raw JSON Actually Is

Top-level shape:

- `mode`
- `summary`
- `witnesses`
- `generated_at`

Observed witness layer counts:

- `request-runtime`: 10
- `card/package`: 6
- `S1`: 7
- `behavior-state`: 26
- `transport`: 3

Verdicts:

- `verified`: 48
- `expected_empty`: 4

This means the file is a run audit matrix, not an HTTP request schema dump.

## Local Alan Canonical Runtime Inputs

The local repo treats the following as first-class architecture/runtime inputs:

### 1. Identity / Scope

- `workspace_key`
- `character_id`
- `user_id`
- `session_id`

Evidence:
- `docs/API-REFERENCE.md`
- `src/server/engine.ts`
- `src/storage/chat-history.ts`

### 2. Domain / Behavior Tendency

- `domain_profile`

Canonical values currently implemented:

- `companion_safe`
- `therapeutic_support`
- `creator_adult`

Evidence:
- `src/behavior/state/types.ts`
- `src/behavior/domain-policy/index.ts`

### 3. Goal Steering

- `goalContext`
- internal metadata projection:
  - `goal_source`
  - `goal_primary`
  - `goal_secondary`
  - `goal_primary_hint`
  - `goal_secondary_hint`

Evidence:
- `src/server/routes/api-v1.ts`
- `src/coordinator/pipeline.ts`

### 4. Static Package Selection

- `response_locale`

Evidence:
- `docs/API-REFERENCE.md`
- `src/coordinator/pipeline.ts`

### 5. Engine Config

- `AlanConfig`
- system/model/timeouts/output style/kernel mode/public-life mode

Evidence:
- `src/types/actions.ts`
- `src/server/config.ts`

## Main Differences Between Online Instance And Local Engine

## Difference A: Online file uses `request_overlay.*`, local engine does not expose that as canonical ingress

The inspected JSON uses fields like:

- `request_overlay.relationship.effective_level`
- `request_overlay.relationship.warmth_boosted`
- `request_overlay.relationship.xp`
- `request_overlay.relationship.level`
- `request_overlay.emotion_dials.intensity`
- `request_overlay.emotion_dials.resilience`
- `request_overlay.emotion_dials.expressiveness`
- `request_overlay.emotion_dials.restraint`
- `request_overlay.installed_skills`
- `request_overlay.active_scenario`

These are not the local repo's canonical API request fields.

Interpretation:

- the online product likely has a pre-processing/request-overlay layer
- that layer enriches or reconstructs behavior runtime inputs before handing control to Alan
- the local repo does not currently document this overlay as a formal public contract

Impact:

- online callers may rely on a richer wrapper schema than local Alan directly accepts
- parity cannot be judged by comparing the raw JSON file to `POST /soulvai2/chat` body 1:1

## Difference B: Local canonical ingress fields are mostly absent from the witness file

The inspected witness file does not surface these as explicit audited fields:

- `domain_profile`
- `workspace_key`
- `character_id`
- `user_id`
- `response_locale`
- `goalContext`
- `goal_source`
- `goal_primary`
- `session_id`

That strongly suggests the file is emitted after these were already resolved or consumed upstream.

Interpretation:

- local repo is ingress-first
- online witness file is runtime-state/audit-first

Impact:

- the online file hides the actual boundary between product request and engine kernel entry
- contract review requires tracing the wrapper layer, not just Alan itself

## Difference C: Online instance treats enriched card fields as important contract surfaces

The file prominently audits:

- `card_data.behavior_profile`
- `card_data.emotion_dials`
- `card_data.proactive_enabled`
- `card_data.output_style`

In local Alan:

- `behavior_profile` is not the main documented canonical runtime contract
- `emotion_dials` has some consumption in PG adapter code
- `output_style` is a real config/runtime concern
- `proactive_enabled` is product/profile-facing rather than kernel-core

Evidence:
- `src/storage/pg/clawti-engine.ts` consumes `emotion_dials.expressiveness`
- `src/types/actions.ts` defines `output_style`

Interpretation:

- the online deployment packages more product-level tuning into `card_data`
- the local repo is more explicit about kernel policy, domain policy, and runtime state than about a fully standardized enriched `card_data` schema

Impact:

- local and online are aligned in spirit, but not in the same schema layer
- online behavior appears more card/package-driven
- local architecture is more kernel/policy-driven

## Difference D: Local engine behavior tendency is domain-policy-driven, online file is overlay-driven

In the local repo, the main global behavior tendency mechanism is:

- `domain_profile`
- resolved into `ResolvedDomainPolicy`

That policy controls:

- allowed act types
- proactive behavior bounds
- intimacy and romance permissions
- S1 semantic frame
- S2 route family
- boundary pre-checks
- tool orchestration allowance

Evidence:
- `src/behavior/domain-policy/index.ts`
- `src/behavior/__tests__/domain-policy.test.ts`

In the online witness file, the most visible "tendency controls" are:

- relationship level / xp
- warmth boost
- emotion dials
- installed skills
- active scenario

Interpretation:

- online instance appears to be driven by a richer upstream product-state wrapper
- local engine expects those concerns to be expressed more canonically through domain policy, runtime state, and metadata

Impact:

- this can create drift in behavior if the online wrapper keeps introducing non-canonical knobs
- it also explains why some online fields feel "real" operationally but are hard to find in the local API reference

## Difference E: Local repo still has known route-level domain inconsistencies

The local repo documents that not every route consumes domain/profile inputs equally.

Important current debt:

- `/soulvai2/*` supports explicit `domain_profile`
- some `/api/v1/*` PG chat/debug paths still hardcode `companion_safe`

Evidence:
- `docs/API-REFERENCE.md`
- `docs/DEVELOPMENT-PLAN.md`

Impact:

- online wrapper may appear more consistent than local raw routes if it always resolves profile before entering Alan
- parity analysis must distinguish product entrypoint from underlying route family

## What Is Actually Aligned

The online file and local Alan do align on several deep runtime concepts:

### 1. Behavior state shape

Shared conceptual fields:

- `relationship_profile.*`
- `personality_profile.*`
- `goal_stack.*`
- `current_emotion_state.*`
- `threshold_overrides.*`
- `await_contract`

This maps cleanly to:
- `src/behavior/state/types.ts`

### 2. System 1 outputs

Shared conceptual fields:

- `event_classification`
- `emotional_interpretation`
- `memory_consolidation`
- `wi_expansion`
- `cognitive_projection`

### 3. Delivery projection

Shared conceptual fields:

- `display_segments`
- `first_visible_token`
- segmented delivery / transport timing

So this is not evidence of two unrelated systems.
It is evidence of the same core behavior engine being embedded in two different contract layers.

## Practical Interpretation

The best mental model is:

```text
Local repo:
  Alan canonical engine contract
  = scope + domain + runtime metadata + kernel policy

Online raw JSON:
  product wrapper + field-audit witness contract
  = request overlay + package enrichment + state witness + transport witness
```

## Risk Assessment

### Risk 1: Wrapper-only fields become de facto production contract

If product logic depends on:

- `request_overlay.relationship.xp`
- `warmth_boosted`
- `active_scenario`
- `installed_skills`

but local Alan does not canonically model them, then:

- behavior becomes hard to reproduce locally
- debugging gets split across two schemas
- parity discussions become ambiguous

### Risk 2: Canonical domain policy can be bypassed conceptually

If tendency is shaped upstream mainly by overlay dials rather than:

- `domain_profile`
- `goalContext`
- `runtime_state`

then policy reasoning becomes fragmented.

### Risk 3: Package schema drift

If `card_data.behavior_profile` / `emotion_dials` evolve only in online packaging logic, local repo may stop being the real source of truth for runtime behavior shaping.

## Objective Bottom Line

The online JSON is not a contradictory Alan contract.
It is a different layer of the same runtime stack.

But it reveals a meaningful architectural split:

- local Alan repo defines the canonical kernel/runtime/API contract
- online deployment appears to add a product-specific request-overlay and audit schema on top

So the main parameter difference is:

```text
local = canonical engine inputs
online = wrapper-enriched runtime witness inputs
```

and not:

```text
local = one engine
online = another engine
```

## Recommended Next Step

Build a formal mapping table:

```text
online field
-> local equivalent
-> layer
-> whether canonical
-> whether consumed today
-> drift risk
```

That table would let the team decide which online wrapper fields should be promoted into Alan's canonical contract, and which should remain product-layer concerns outside the kernel boundary.

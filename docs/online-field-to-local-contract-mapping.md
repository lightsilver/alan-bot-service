# Online Field To Local Contract Mapping

Date: 2026-04-02

Related files:
- Online witness: `/home/jehuty/下载/field-contract-matrix-2026-04-02.raw.json`
- Analysis note: `/mnt/nas/vault/tasks/musk-reply-quality-2026-04-02/alan-online-vs-local-contract-analysis.md`
- Local repo: `/media/jehuty/4A20C54820C53BA7/openclawVPS/alan`

## Purpose

This document maps the observed online witness fields to the local Alan engine contract surface.

It distinguishes three cases:

1. fields that map cleanly to local canonical contract
2. fields that only map to local internal/runtime state
3. fields that currently have no canonical local ingress equivalent

## Mapping Legend

- `Canonical ingress`
  local repo explicitly models this as a stable request/config input
- `Internal/runtime`
  local repo has a corresponding runtime concept, but not as a public ingress field
- `Wrapper-only`
  online field appears to belong to an upstream wrapper/product layer rather than Alan canonical contract

## A. Request Runtime / Overlay Fields

| Online field | Local equivalent | Layer | Status | Notes |
| --- | --- | --- | --- | --- |
| `request_runtime.effective_level` | none canonical | wrapper/product | Wrapper-only | No first-class local request field with this name or contract |
| `request_runtime.warmth_boosted` | none canonical | wrapper/product | Wrapper-only | Could influence tone upstream, but local repo has no canonical ingress for it |
| `request_runtime.xp` | none canonical | wrapper/product | Wrapper-only | Online wrapper appears to derive progression tier from XP; local repo uses relationship/runtime state instead |
| `request_runtime.level` | none canonical | wrapper/product | Wrapper-only | Same as above |
| `request_runtime.intensity` | partial analog: `emotion_dials.*` / runtime emotion | package/runtime | Internal/runtime | Local repo has emotion state and some `emotion_dials` use, but not a canonical request overlay field |
| `request_runtime.resilience` | no canonical ingress | wrapper/product | Wrapper-only | Could be approximated by personality/boundary/runtime state, but not formally modeled as request input |
| `request_runtime.expressiveness` | partial analog: `emotion_dials.expressiveness` | package/runtime | Internal/runtime | Local PG adapter reads expressiveness from profile/card metadata in some proactive paths |
| `request_runtime.restraint` | no canonical ingress | wrapper/product | Wrapper-only | Local behavior has inhibition/boundary sensitivity, but not as request overlay |
| `request_runtime.installed_skills` | none canonical | wrapper/product | Wrapper-only | No formal Alan request field; online wrapper likely injects it into prompt context |
| `request_runtime.active_scenario` | no canonical ingress | wrapper/product | Wrapper-only | Local prompt can consume scenario from card/profile, but not a request overlay scenario object |

## Assessment

This whole block looks like upstream product state, not Alan-native API contract.

## B. Card / Package Fields

| Online field | Local equivalent | Layer | Status | Notes |
| --- | --- | --- | --- | --- |
| `card_data.system_prompt` | `card_data.system_prompt` | package | Canonical ingress | Directly supported locally |
| `card_data.post_history_instructions` | `card_data.post_history_instructions` | package | Canonical ingress | Directly supported locally |
| `card_data.mes_example` | `card_data.mes_example` | package | Canonical ingress | Directly supported locally |
| `card_data.output_style` | `AlanConfig.output_style` / metrics output style | config/runtime | Internal/runtime | Real local concept, but not normally carried inside card_data canonical API |
| `card_data.custom_emotions` | `behavioral_engine.custom_emotions` | package/runtime | Internal/runtime | Supported conceptually, often empty |
| `card_data.behavior_profile` | partial local analog: package/profile-specific metadata | package | Internal/runtime | Used in online witness, but not the main local canonical package contract |

## Notes

`behavior_profile` is the largest schema divergence in the package layer.

The online witness treats it as a meaningful control surface:

- speech cadence
- metaphor style
- proactive style
- relationship progression model

The local repo does not currently present that as the core documented canonical package API. It is more kernel/policy-driven.

## C. Canonical Local Ingress Fields Missing From Online Witness

These are first-class in local Alan, but do not show up as explicit witness rows in the online file:

| Local canonical field | Online witness presence | Notes |
| --- | --- | --- |
| `workspace_key` | missing | suggests witness is post-resolution |
| `character_id` | missing | same |
| `user_id` | missing | same |
| `session_id` | missing | same |
| `domain_profile` | missing | important architectural mismatch in viewpoint |
| `response_locale` | missing | another sign the witness file is not ingress-oriented |
| `goalContext` | missing | goal steering is not surfaced as explicit witness input |
| `goal_source` / `goal_primary` | missing | despite being important in local prompt steering |

## Assessment

This is the strongest evidence that the online file is not an API request contract dump.

It is a post-normalization runtime witness.

## D. Domain Policy Mapping

| Concept | Local implementation | Online witness equivalent | Status |
| --- | --- | --- | --- |
| Global behavior tendency | `domain_profile` | no explicit witness row | Mismatch in surface |
| Capability gating | `ResolvedDomainPolicy.capability_profile` | not explicit | Hidden upstream/downstream |
| S1 semantic frame | `ResolvedDomainPolicy.s1_policy` | not explicit | Hidden |
| S2 route family | `ResolvedDomainPolicy.s2_route_policy` | not explicit | Hidden |
| Boundary blocking | `hardBoundaryPreCheck` / domain policy | not explicit | Hidden |

## Assessment

The local repo treats domain policy as a primary architecture layer.

The online witness file does not expose it as an explicit first-class observed field.

That suggests either:

1. the online audit is focused on downstream runtime values, or
2. the online wrapper resolves domain/policy before generating the witness matrix

## E. Goal Steering Mapping

| Concept | Local implementation | Online witness equivalent | Status |
| --- | --- | --- | --- |
| Mission vs baseline behavior shaping | `goal_source`, `goal_primary`, `goal_secondary`, hints | not explicit | Missing from witness |
| Prompt-level goal context | `buildGoalContextFromMetadata()` | not explicit | Missing from witness |
| Domain goals in state | `goal_stack.domain_goals` | present | Internal/runtime |

Observed local fact:

- local Alan does inject `Mission mode` and `Baseline mode` guidance into the assembled prompt when goal metadata is present

Observed witness fact:

- only `goal_stack.domain_goals` is visible in the witness matrix

## Assessment

The online file preserves downstream goal state, but hides the upstream goal metadata contract.

## F. Behavior State Mapping

This is the most aligned section.

| Online field family | Local equivalent | Status |
| --- | --- | --- |
| `relationship_profile.*` | `RuntimeState.relationship_profile.*` | Strong match |
| `personality_profile.*` | `RuntimeState.personality_profile.*` | Strong match |
| `goal_stack.*` | `RuntimeState.goal_stack.*` | Strong match |
| `current_emotion_state.*` | `RuntimeState.current_emotion_state.*` | Strong match |
| `threshold_overrides.*` | `RuntimeState.threshold_overrides.*` | Strong match |
| `await_contract` | `RuntimeState.await_contract` | Strong match |

## Assessment

This strongly indicates the online system is still using Alan's runtime-state model or a very close derivative.

## G. S1 Mapping

| Online field | Local equivalent | Status |
| --- | --- | --- |
| `s1.cognitive_projection` | S1 output | Strong match |
| `s1.event_classification.importance` | S1 output | Strong match |
| `s1.emotional_interpretation` | S1 output | Strong match |
| `s1.wi_expansion` | S1 output | Strong match |
| `s1.memory_consolidation` | S1 output | Strong match |
| `s1.custom_deltas` | S1 extension path | Match, often empty |
| `s1.social_actions` | S1 extension path | Match, often empty |

## Assessment

System 1 contract appears strongly aligned.

## H. Transport Mapping

| Online field | Local equivalent | Status |
| --- | --- | --- |
| `transport.display_segments` | final delivery projection | Strong match |
| `transport.chunk_streaming` | segmented/chunk transport | Strong match |
| `transport.first_visible_token` | pipeline metric | Strong match |

## Assessment

Transport/output witness layer is aligned with local observability concepts.

## Biggest Drift Points

## 1. Wrapper-only progression and emotion knobs

These online fields have no stable local ingress contract:

- `effective_level`
- `warmth_boosted`
- `xp`
- `level`
- `resilience`
- `installed_skills`
- `active_scenario`

These are likely the biggest reconciliation problem.

## 2. `behavior_profile` as a product package contract

Online appears to rely on it more heavily than the local canonical docs do.

## 3. Hidden domain/goal ingress

The local architecture is explicit about:

- `domain_profile`
- `response_locale`
- `goalContext`

but the online witness hides them.

That makes contract comparisons misleading unless the wrapper layer is documented too.

## Proposed Resolution Strategy

For each online field, choose one of the following:

### Option A: Promote to canonical Alan ingress

Use when:

- the field is stable
- multiple product surfaces depend on it
- behavior meaning should be kernel-visible

Candidates to consider:

- possibly `active_scenario`
- possibly a normalized progression tier, but not raw `xp` unless product-wide

### Option B: Keep as product wrapper field

Use when:

- the field is highly product-specific
- the kernel should not depend on it directly

Likely examples:

- `warmth_boosted`
- `installed_skills`
- raw `xp` and `level`

### Option C: Translate into existing local canonical fields

Use when:

- the online field is redundant with local policy/state concepts

Examples:

- progression-related overlay fields could translate into runtime relationship state
- some emotion dials could map to package metadata or state settlement instead of request ingress

## Bottom Line

The mapping result is:

- runtime state: mostly aligned
- S1: aligned
- transport: aligned
- package layer: partially aligned
- ingress/request layer: significantly different

So if the team wants parity, the main work is not in the kernel.
It is in documenting and regularizing the online wrapper-to-Alan ingress translation layer.

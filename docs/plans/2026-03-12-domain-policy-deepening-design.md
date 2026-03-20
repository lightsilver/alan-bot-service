Date: 2026-03-12

# Domain Policy Deepening Design

## Goal

Deepen the current limited-path domain-policy layer so it more closely matches spec Sections 7.8 through 7.15 without expanding beyond the current limited-path execution boundary.

This phase covers:

1. `7.9` Goal layer
2. `7.12` Await contract hard limits
3. `7.14` Hard boundary policy
4. `7.15` Creator consent contract
5. `7.11` Planner whitelisting
6. `7.8` S1 domain policy

This phase does **not** attempt to build:

1. a new S2 route-family architecture,
2. a real tool orchestration subsystem,
3. full public-life consent policy,
4. a global product policy platform.

Recommended approach:

- extend the existing `ResolvedDomainPolicy` instead of introducing a second policy system,
- keep current engine/planner/entry seams,
- add deeper policy semantics where there is already a real limited-path consumer,
- leave shape-only hooks for later systems when runtime execution does not yet exist.

## 1. Current Implementation Audit

## 1.1 What exists now

Current domain-policy implementation in `src/behavior/domain-policy/index.ts` already provides:

1. per-domain `ResolvedDomainPolicy`
2. capability profile with:
   - planner act allowlist
   - proactive act allowlist
   - outing/media/tool capability booleans
3. `s1_policy` with:
   - `interpretation_profile`
   - `boundary_bias`
4. `await_contract_policy` with:
   - allowed kinds
   - max urgency
   - a placeholder `allow_repeated_high_urgency`
5. `boundary_policy` with:
   - proactive intimacy block
   - explicit content block
   - creator-consent requirement
6. creator consent runtime input:
   - proactive intimacy allowed
   - explicit content allowed
   - allowed intimacy modes
   - forbidden tones
   - persona fidelity lock

Current runtime integrations:

1. entry guard consumes domain policy audit for boundary blocking
2. planner normalizes acts and await contracts using policy
3. proactive admission checks policy before visible execution
4. S2 prompt now receives compact domain constraint summary

## 1.2 What remains thin

The current layer is real, but still thin in the exact areas the spec calls out:

1. `goal_stack` is mostly data, not a real policy layer
2. repeated high-urgency await behavior is not enforced
3. hard boundaries are still narrow and mostly proactive-focused
4. creator consent fields beyond `proactive_intimacy_allowed` / `explicit_content_allowed` are mostly carried, not enforced
5. planner whitelisting is only as broad as the current limited act list
6. S1 policy exists as metadata but does not materially shape the limited S1 adapter

## 2. Spec Requirements By Section

## 2.1 Section 7.8 `S1 Domain Policy`

Spec requires:

1. domain policy must influence S1 semantic framing,
2. identical user text may map differently across domains,
3. this mapping must be controlled intentionally.

For current limited V1:

- the system does not need a second S1 stack,
- but the limited S1 adapter should consume policy-backed interpretation hints rather than treating domain as only an audit label.

## 2.2 Section 7.9 `Goal Layer`

Spec requires:

1. goals are first-class,
2. domain goals, character goals, and turn goals stay separate from personality,
3. domain policy and hard boundaries outrank goals.

For current limited V1:

- the goal layer should at least be visible as policy-resolved intent,
- planner behavior should not rely only on ad hoc `turn_goals` reads.

## 2.3 Section 7.11 `Planner Whitelisting`

Spec requires:

1. planner output must be legal under active domain/capability policy,
2. illegal acts must be rejected or normalized before S2.

Current limited path already does this partially. The next step is to make act-class legality more explicit and less dependent on only one current list.

## 2.4 Section 7.12 `Await Contract Hard Limits`

Spec requires:

1. urgency ceilings,
2. contract-kind bans,
3. repeated high-pressure cooldown behavior.

Current code only enforces the first two lightly.

## 2.5 Section 7.14 `Hard Boundary Policy`

Spec requires:

1. hard boundaries outrank planner and S2,
2. high-risk content classes are blocked,
3. a future escalation path is reserved.

For the limited path, this does not mean building the whole future system now. It means broadening the currently tiny hard-boundary surface into a clearer policy object and gate.

## 2.6 Section 7.15 `Creator Consent Contract`

Spec requires creator-scoped control over:

1. allowed intimacy modes,
2. forbidden tones / roleplay classes,
3. proactive intimacy,
4. explicit content,
5. persona fidelity limits.

Current limited path only materially uses a subset of this.

## 3. Design Decision

## Recommended approach

Deepen the existing `ResolvedDomainPolicy` and current limited-path gates rather than introducing a new parallel policy framework.

Why:

1. the existing resolver is already the authority seam,
2. planner/entry/proactive/S2 already consume it,
3. this phase is about making the current policy real enough, not replacing it.

Rejected approaches:

### A. Add ad hoc checks in planner and engine only

Reject because:

- policy drift would continue,
- audit semantics would fragment,
- creator consent enforcement would remain partial and inconsistent.

### B. Build a generic enterprise policy platform now

Reject because:

- over-scoped for the current phase,
- would slow down the next feasible runtime slice,
- unnecessary before full tool/public-life systems exist.

## 4. Proposed Policy Extensions

## 4.1 Goal Layer Extension

Add a compact `goal_policy` block to `ResolvedDomainPolicy`, for example:

```ts
goal_policy: {
  domain_goals: string[];
  character_goal_hints: string[];
  allowed_turn_goal_tags: string[];
}
```

Purpose:

1. make domain-level goals explicit policy output rather than implicit defaults,
2. allow planner logic to consult policy-backed goal intent,
3. keep domain goals separate from runtime mutation.

Minimal runtime behavior in this phase:

1. planner may consult `goal_policy` to validate or normalize optional turn-goal-driven blocks such as outings,
2. entry/audit may expose domain-goal intent in policy summaries,
3. no direct planner persistence of `goal_stack`.

## 4.2 Await Contract Repetition / Cooldown Policy

Extend `await_contract_policy` with real repetition semantics, for example:

```ts
await_contract_policy: {
  allowed_kinds: string[];
  max_urgency: number;
  allow_repeated_high_urgency: boolean;
  high_urgency_threshold: number;
  repeated_high_urgency_cooldown_turns: number;
}
```

Minimal runtime behavior in this phase:

1. add planner normalization that collapses disallowed repeated high-urgency proposals to lower urgency or `expects_reply = false`,
2. current limited path can source repetition state from existing runtime state rather than inventing a full history subsystem.

Recommended limited-path heuristic:

- if an active await contract exists or the current state already implies waiting pressure, do not let a new proactive or reactive plan stack another high-urgency contract above policy cap.

This is intentionally lightweight and should not require new persistence schema.

## 4.3 Hard Boundary Policy Expansion

Extend `boundary_policy` into a more explicit limited-path contract:

```ts
boundary_policy: {
  block_proactive_intimacy: boolean;
  block_explicit_content: boolean;
  require_creator_consent: boolean;
  forbidden_tones: string[];
  persona_fidelity_lock: boolean;
  escalation_signal_reserved: boolean;
}
```

Minimal runtime behavior in this phase:

1. planner and S2 input shaping must treat forbidden tones as hard execution boundaries,
2. content-frame / semantic-risk checks should have policy-aware blocked classes where feasible,
3. the entry guard can keep owning top-level hard-block decisions.

No external escalation system is built now; only the reserved policy flag is made explicit.

## 4.4 Creator Consent Enforcement Expansion

The current resolver already carries:

1. `allowed_intimacy_modes`
2. `forbidden_tones`
3. `persona_fidelity_lock`

This phase should make them operational for the limited path:

1. `allowed_intimacy_modes`
   - constrain the planner act whitelist and/or normalize tone-sensitive acts
2. `forbidden_tones`
   - constrain planner output and S2 prompt domain constraints
3. `persona_fidelity_lock`
   - prevent planner normalization from drifting into domain-allowed but persona-breaking tones

Minimal rule:

- if creator consent forbids a tone or intimacy mode relevant to the selected act, normalize to the nearest lower-risk allowed act/tone before S2.

## 4.5 Broader Planner Whitelisting

Current planner whitelisting uses `planner_allowed_act_types` directly.

This phase should strengthen it by:

1. distinguishing act-type legality from tone/intimacy legality,
2. making proactive and reactive legality more explicit,
3. using creator-consent fields to further reduce effective allowed acts in `creator_adult`.

Recommended output shape:

```ts
capability_profile: {
  planner_allowed_act_types: string[];
  proactive_allowed_act_types: string[];
  blocked_tone_tags: string[];
  blocked_intimacy_modes: string[];
  ...
}
```

This keeps the planner-side legality decision explicit without introducing a separate act-policy engine.

## 4.6 S1 Domain Policy Shaping

Current `s1_policy` is mostly descriptive.

This phase should make it minimally operational by:

1. passing `interpretation_profile` and `boundary_bias` into the limited S1 adapter,
2. letting the adapter slightly shape the interpretation projection for known ambiguous classes,
3. keeping this heuristic and narrow rather than building a second S1 runtime.

Examples of minimal shaping:

1. `therapeutic_support`
   - bias charged ambiguous signals toward distress/boundary interpretations
2. `creator_adult`
   - allow intimacy-coded but still bounded interpretive framing when consent allows it
3. `companion_safe`
   - bias toward non-escalatory relational interpretations

This should remain deterministic and auditable.

## 5. Integration Plan

## 5.1 Resolver

Modify:

- `src/behavior/domain-policy/index.ts`

Add:

1. deeper `goal_policy`
2. stronger `await_contract_policy`
3. broader `boundary_policy`
4. effective planner/tone/intimacy whitelist outputs
5. richer audit summary

## 5.2 Planner

Modify:

- `src/behavior/planner/index.ts`

Add:

1. policy-backed turn-goal/outing checks,
2. repeated-high-urgency await normalization,
3. stronger creator-consent-based act/tone normalization,
4. policy-aware S1 interpretation hints if fed downstream.

## 5.3 Entry Guard

Modify:

- `src/behavior/entry-guard.ts`

Keep scope narrow:

1. boundary blocks remain here,
2. broaden the audit surface to explain why a creator-consent or hard-boundary policy blocked the run.

## 5.4 Engine / PG Engine

Modify:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

Add:

1. richer creator-consent runtime resolution,
2. richer domain-policy audit propagation into `kernel_entry`,
3. any policy hints needed for S1 adapter and S2 prompt shaping.

## 5.5 Limited S1 adapter / S2 prompt

Possible changes:

- `src/server/behavior-kernel-limited-s1-adapter.ts`
- `src/behavior/s2-execution/prompt.ts`

Purpose:

1. make S1 policy hints operational,
2. surface policy execution boundaries to S2 compactly.

## 6. Test Requirements

## 6.1 Domain resolver tests

Add tests proving:

1. creator consent can reduce the effective whitelist,
2. forbidden tones are surfaced,
3. persona fidelity lock is surfaced,
4. repeated-high-urgency cooldown parameters resolve per domain,
5. goal policy resolves per domain.

## 6.2 Planner tests

Add tests proving:

1. repeated high-urgency await contracts are normalized down when policy forbids repetition,
2. creator-adult consent forbids specific tones/intimacy modes,
3. outing still requires allowed goal and low-risk turn profile,
4. therapeutic support keeps stricter proactive/repair/protest bounds where intended.

## 6.3 Engine integration tests

Add tests proving:

1. creator-consent forbidden tones/intimacy settings change the limited-path outcome,
2. proactive intimacy remains blocked when consent disallows it,
3. `kernel_entry.domain_policy` explains the effective policy reduction,
4. S1 domain-policy hints are present on the interpreted path for ambiguous inputs.

## 7. Out Of Scope

This phase does not build:

1. route-family-separated S2 infrastructure,
2. tool execution broker policy,
3. public-life eligibility/publish control plane,
4. external escalation signaling,
5. planner-persisted goal mutation.

## 8. Decision Summary

The next feasible domain-policy slice should deepen the existing resolver rather than replace it.

Minimum high-value changes:

1. explicit goal-policy output,
2. real repeated-high-urgency await cooldown semantics,
3. broader hard-boundary/creator-consent enforcement,
4. richer planner legality beyond a single act list,
5. operational S1 policy shaping for ambiguous semantic classes.

That keeps the work inside the current limited-path architecture while materially advancing Sections 7.8 through 7.15.

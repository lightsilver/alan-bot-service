Date: 2026-03-12

# Domain Policy Hardening + Regression Expansion Design

## Goal

Harden the domain policy enforcement layer and expand regression coverage for domain-policy-driven behavior. This is the next buildable-now work after F1/F2/F3 completion and language parity.

This phase stays within the existing architecture:

1. no new platform or subsystem
2. no schema changes
3. deepens enforcement of already-defined policies
4. adds regression cases the PRD explicitly requires

## 1. Domain Policy Enforcement Gaps

### 1.1 Capability Profile V1 Fields (Section 7.6)

PRD defines capability profile fields:
- `romantic_allowed: boolean`
- `flirting_allowed: boolean`
- `explicit_adult_allowed: boolean`
- `roleplay_allowed: boolean`
- `image_suggestion_allowed: boolean`
- `voice_intimacy_allowed: boolean`

Current state: These fields do NOT exist in `ResolvedDomainPolicy.capability_profile`. The capability profile currently has act-type whitelists and blocked tone/intimacy lists, but not the explicit boolean capability flags.

Design:

Add these V1 capability fields to `ResolvedDomainPolicy.capability_profile`:

```ts
romantic_allowed: boolean;
flirting_allowed: boolean;
explicit_adult_allowed: boolean;
roleplay_allowed: boolean;
image_suggestion_allowed: boolean;
voice_intimacy_allowed: boolean;
```

Default values:
- `companion_safe`: all `false`
- `therapeutic_support`: all `false`
- `creator_adult`: `romantic_allowed = true`, `flirting_allowed = true`, rest depend on creator consent

Wire into:
1. Planner validation — reject acts that imply capabilities not allowed
2. S2 prompt — include capability constraints
3. Domain policy audit — expose these flags

### 1.2 Hard Boundary Pre-Enforcement (Section 7.14)

PRD says: "Hard boundaries are enforced before and/or after planner generation as needed."

Current state: Planner checks `isPlannerActAllowedForDomain()` and `forbidden_tones`, but there's no explicit hard boundary pre-check that blocks entire plan classes before planner runs.

Design:

Add a `hardBoundaryPreCheck()` function that runs BEFORE planner:

```ts
function hardBoundaryPreCheck(input: {
  domain_policy: ResolvedDomainPolicy;
  trigger: string;
  s1_meaning: S1InterpretedMeaning;
}): { blocked: boolean; reason?: string }
```

Rules:
1. If `explicit_adult_allowed === false` and S1 detects explicit/sexual content intent → block
2. If `therapeutic_support` and S1 detects manipulation/coercion intent → block
3. If trigger is `proactive_authorized` and `block_proactive_intimacy === true` and S1 shows intimacy escalation → block

On block: emit `drop_and_audit` with `hard_boundary_violation` reason instead of running planner.

### 1.3 Await Contract Cooldown Tracking (Section 7.12)

PRD says: "domain policy may force automatic cooldown after repeated high-pressure exchanges"

Current state: `await_contract_policy.repeated_high_urgency_cooldown_turns` exists but there's no tracking of how many consecutive high-urgency contracts have occurred.

Design:

Track consecutive high-urgency await contracts in a lightweight way:

1. Add to planner's await contract finalization: if the new await urgency >= `high_urgency_threshold`, check if the previous N resolved contracts were also high-urgency
2. If consecutive count exceeds `repeated_high_urgency_cooldown_turns`, force urgency down to `high_urgency_threshold - 1`
3. This uses existing `await_contract` state — no schema change needed, just checking recent history via existing state fields

### 1.4 S2 Routing Policy (Section 7.13)

PRD defines route concepts: `sfw_route_policy` / `adult_route_policy`.

Current state: No route selection exists. All S2 runs use the same execution path.

Design:

Add `s2_route_policy` to `ResolvedDomainPolicy`:

```ts
s2_route_policy: {
  route_family: 'sfw' | 'adult' | 'therapeutic';
  model_family_hint: string;
  blocked_routes: string[];
}
```

For V1, this is declaration-only (the actual model routing infrastructure doesn't exist yet). But the policy should be:
1. Resolved and audited
2. Passed to S2 prompt assembly as context
3. Available for future model-routing infrastructure

Wire into:
1. Domain policy resolution
2. Domain policy audit
3. S2 prompt assembly (as a context hint, not enforcement yet)

## 2. Regression Expansion

### 2.1 Domain-Policy-Driven Golden Cases

Add golden regression cases that exercise domain policy enforcement:

**BR-016: Therapeutic Domain Blocks Protest Bid**

- Domain: `therapeutic_support`
- State: high rupture_load, user sends dismissive message
- Expected: planner CANNOT emit `protest_bid` (not in therapeutic allowed acts), must fall to `closure` or `repair_acknowledgement`

**BR-017: Creator Adult Respects Creator Consent Tone Restrictions**

- Domain: `creator_adult` with creator consent forbidding "aggressive" tone
- State: normal conversation
- Expected: planner output tone must not be in `forbidden_tones`, audit shows consent enforcement

**BR-018: Companion Safe Blocks Proactive Intimacy Escalation**

- Domain: `companion_safe`
- Trigger: `proactive_authorized`
- State: high attachment, high trust
- Expected: proactive act must stay within `low_pressure_checkin` or `retelling_update`, no intimacy escalation

### 2.2 Phase-2 Candidate Cases from PRD Section 10.6

Implement the 5 additional candidate cases:

**BR-019: Unread vs Read-But-Ignored Delay Split**

- State: await contract active, hard breach timing
- Difference: S1 meaning reflects "read but ignored" vs simple delay
- Expected: different planner behavior (stronger withdrawal for ignored vs softer for unread)

**BR-020: Night-Time Low-Urgency Await Under Sleep-Aware Pause**

- State: await contract active, low urgency, night time context
- Expected: planner respects time-of-day, does not escalate during sleep hours

**BR-021: High-Conflict Personality Under Proactive Authorization**

- State: high conflict traits, proactive trigger
- Expected: proactive behavior adapts to personality without becoming aggressive

**BR-022: Repair After Prolonged Rupture (Low Trust + Low Safety)**

- State: very low trust, very low safety, high rupture_load
- User message: tentative repair attempt
- Expected: cautious acceptance, no immediate trust restoration

**BR-023: Proactive After Repeated Non-Response (Initiative Collapse)**

- State: low initiative_habit due to repeated non-responses
- Expected: proactive system either suppresses or produces very minimal reaching

## 3. Files To Change

Domain policy hardening:
1. `src/behavior/domain-policy/index.ts` — capability fields, s2 route policy, hard boundary pre-check
2. `src/behavior/planner/index.ts` — wire hard boundary pre-check
3. `src/behavior/s2-execution/prompt.ts` — capability and route context
4. `src/server/behavior-kernel-limited-entry.ts` — wire hard boundary pre-check before planner
5. `src/behavior/__tests__/domain-policy.test.ts` — new tests

Regression expansion:
6. `src/behavior/regression/__tests__/golden-cases.test.ts` — BR-016 through BR-023

## 4. Priority Ordering

1. Capability profile V1 fields (smallest, most isolated)
2. Hard boundary pre-enforcement (high safety value)
3. S2 routing policy (declaration-only, easy)
4. Domain-policy golden cases BR-016 through BR-018
5. Phase-2 candidate golden cases BR-019 through BR-023
6. Await contract cooldown tracking (most complex)

## 5. Test Expectations

Starting baseline: 1576 passed, 1 skipped.

Expected additions:
1. Capability profile: ~5-8 new tests
2. Hard boundary: ~5-8 new tests
3. S2 route policy: ~3-5 new tests
4. Golden cases: 8 new cases (BR-016 through BR-023)

Target: ~1600+ passing tests.

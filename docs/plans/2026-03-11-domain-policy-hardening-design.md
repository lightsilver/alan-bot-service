# Domain Policy Hardening Design

Date: 2026-03-11

## Goal

Add a minimum viable domain-policy resolver/gate for the current limited behavior-kernel path so domain authority is no longer just `domain_profile` plumbing plus scattered local checks.

This slice is intentionally narrow:

- limited path only
- `user_message`, `direct_message`, and `proactive_authorized` admission/planning/execution only
- no new tool/media/public-life execution policy
- no full product-wide policy system rewrite

## Scope Decision

Recommended approach: add a small, explicit domain-policy resolver that produces a runtime policy object consumed by the entry guard, planner, and proactive admission checks.

Why:

1. The spec requires policy authority above trigger policy, planner, and S2.
2. The current code already carries `domain_profile` as a first-class input, so the missing piece is authority resolution, not basic identification.
3. A resolver object is the smallest unit that can later grow into broader policy enforcement without forcing a second planner or a second gate stack.

Rejected alternatives:

### A. Keep ad hoc checks in entry/planner code

Reject because this continues the current problem:

- policy rules remain implicit
- creator consent remains metadata-shaped rather than authoritative
- planner and entry checks drift apart

### B. Build the full spec-level domain system now

Reject because that would overreach the current limited-path goal. This slice should harden the main safety seams first, not solve the full future-phase policy platform.

## 1. Current Domain Policy In The Codebase

Current state is mixed:

### 1.1 What already exists

- `domain_profile` is a first-class runtime identity field in behavior state.
- Product/control-plane/bootstrap flows resolve an effective domain profile.
- `soulvai2`/PG product paths accept explicit `domain_profile` input and can resolve it from canonical workspace sources.
- Character package/control-plane paths already treat `runtime_domain_profile` as a real bootstrap input.
- Some limited-path behavior already depends on domain:
  - `maybeBuildOutingOfferBlueprint()` only enables public dispatch for `creator_adult`
  - the planner uses `state.identity.domain_profile` in a few localized checks
- proactive limited admission already carries coarse consent booleans:
  - `proactive_runtime_policy_authorized`
  - `proactive_consent_allowed`

### 1.2 What is missing

There is no actual domain-policy authority layer yet.

In practice, current “domain policy” is mostly:

1. resolve `domain_profile`
2. thread it through state and engine metadata
3. perform isolated local checks in a few modules

Missing today:

- capability whitelist by domain
- explicit S1 domain-policy injection
- planner act whitelist tied to domain policy
- await-contract hard limits tied to domain policy
- hard boundary policy precedence as a real gate
- creator-consent policy as a structured runtime authority object

### 1.3 Audit conclusion

The repo already has:

- domain identity
- domain bootstrap resolution
- a few localized domain-conditioned behaviors

It does **not** yet have:

- a canonical domain-policy resolver
- a shared resolved policy object
- consistent enforcement order matching spec Section 7.16

## 2. What The Spec Requires

Relevant spec sections: 7.8 through 7.16.

### 2.1 S1 domain policy

The spec requires domain policy to influence S1 semantic framing.

Minimum implication for this slice:

- the system must provide explicit domain-policy inputs to the limited-path interpretation layer
- even if the current limited S1 adapter remains heuristic, it should consume policy-backed constraints rather than only raw `domain_profile`

### 2.2 Capability whitelist by domain

The spec requires a capability/profile model, not just a coarse domain switch.

Minimum implication:

- the resolved domain policy must explicitly state what the limited path is allowed to do in this domain

### 2.3 Planner whitelisting

The planner may only emit act types allowed by active domain policy and capability profile.

Minimum implication:

- after act resolution, limited-path code must validate the act against a domain-specific allowlist before S2

### 2.4 Await-contract hard limits

The spec requires domain policy to bound:

- allowed contract kinds
- urgency ceilings
- repetition/cooldown behavior

Minimum implication:

- the resolved domain policy must cap contract kinds and urgency for the limited path

### 2.5 S2 routing policy

The spec assigns S2 route selection to domain policy.

For this slice:

- do not build full route-family infrastructure
- but the resolver should still have a place to declare route policy so later enforcement is not bolted on awkwardly

### 2.6 Hard boundary precedence

The spec’s authority order is:

1. hard boundary policy
2. domain profile and capability whitelist
3. trigger policy matrix
4. planner blueprint
5. S2 execution

Minimum implication:

- a hard-boundary/domain-policy gate must run before planner/S2 admission on the limited path

### 2.7 Creator consent as runtime authority

For `creator_adult`, creator-scoped consent must decide at minimum:

- allowed intimacy modes
- forbidden tones/roleplay classes
- whether proactive intimacy is allowed
- whether explicit content is allowed
- persona fidelity limits

Minimum implication:

- creator consent must become a structured runtime input to the resolver, not just a loose metadata boolean

## 3. Minimum Viable Domain-Policy Resolver For The Limited Path

## Recommended design

Add a pure resolver module that outputs a compact `ResolvedDomainPolicy` object for the limited path.

Suggested location:

- `src/behavior/domain-policy/index.ts`

Suggested output shape:

```ts
interface ResolvedDomainPolicy {
  domain_profile: DomainProfile;
  capability_profile: {
    planner_allowed_act_types: string[];
    proactive_allowed_act_types: string[];
    allow_outing_offer: boolean;
    allow_media_payload: boolean;
    allow_tool_orchestration: boolean;
  };
  s1_policy: {
    interpretation_profile: 'companion_safe' | 'therapeutic_support' | 'creator_adult';
    boundary_bias: 'strict' | 'moderate';
  };
  await_contract_policy: {
    allowed_kinds: string[];
    max_urgency: number;
    allow_repeated_high_urgency: boolean;
  };
  boundary_policy: {
    block_proactive_intimacy: boolean;
    block_explicit_content: boolean;
    require_creator_consent: boolean;
  };
  creator_consent: {
    proactive_intimacy_allowed: boolean;
    explicit_content_allowed: boolean;
    allowed_intimacy_modes: string[];
    forbidden_tones: string[];
    persona_fidelity_lock: boolean;
  } | null;
}
```

This does not need to be globally perfect. It only needs to be authoritative enough for the current limited path.

## Resolver inputs

Minimum inputs:

- effective `domain_profile`
- trigger class
- whether the run is proactive
- creator-consent runtime inputs, if present

Optional later inputs:

- workspace policy config
- tenant-level boundary overrides
- domain-specific cooldown history

## 4. Creator-Consent And Proactive-Intimacy As Explicit Runtime Inputs

Current state:

- proactive admission uses coarse metadata booleans

Required change:

- introduce explicit runtime inputs for creator consent / proactive intimacy

Recommended limited-path input shape:

```ts
interface CreatorConsentRuntimeInput {
  proactive_intimacy_allowed: boolean;
  explicit_content_allowed: boolean;
  allowed_intimacy_modes?: string[];
  forbidden_tones?: string[];
  persona_fidelity_lock?: boolean;
}
```

For this slice, these values may still come from config or trusted metadata, but they must be resolved into one explicit runtime object and passed into the domain-policy resolver.

Design rule:

- engine code should no longer make consent decisions directly from loose metadata flags once the resolver exists
- instead, engine resolves `CreatorConsentRuntimeInput` and asks domain policy for the final answer

Why this matters:

- it centralizes authority
- it matches spec Section 7.15
- it makes audit output explainable

## 5. Integration Points

### 5.1 Entry guard

The entry guard should consume resolved domain policy for:

- `policy_allows_entry`
- proactive consent/proactive intimacy checks
- high-level boundary blocks

The entry guard should stay small:

- it should not become the full policy engine
- it should consume resolved policy outputs

### 5.2 Planner

The planner should consume resolved domain policy for:

- act whitelist validation
- proactive act whitelist validation
- await-contract normalization ceilings
- outing-offer gating

This lets planner behavior say:

- “the act resolved”
- “the domain allows it”

instead of assuming those are the same thing.

### 5.3 Proactive admission

The proactive path should use resolved domain policy for:

- whether proactive contact is allowed at all
- whether proactive intimacy is blocked
- which proactive acts are legal in this domain
- whether the resulting await contract is allowed

### 5.4 Limited S1 adapter / interpretation layer

For this slice, do not build a second S1 stack.

Minimum requirement:

- the limited S1 adapter should accept domain-policy hints or a resolved interpretation profile
- this keeps the future S1 domain-policy contract explicit even if the current implementation remains heuristic

### 5.5 Engine / PG engine

Both engine entrypoints should:

1. resolve creator-consent runtime input
2. resolve domain policy
3. pass resolved policy into entry/planner/proactive branches
4. include domain-policy audit summary in `kernel_entry`

## 6. Test Coverage Requirements

### 6.1 Resolver unit tests

Add tests for:

- `companion_safe` limited policy
- `therapeutic_support` limited policy
- `creator_adult` limited policy with creator consent present
- proactive intimacy blocked when creator consent disallows it

### 6.2 Entry-guard integration tests

Add tests for:

- entry blocked when domain policy forbids the act/trigger
- proactive blocked when creator consent disallows proactive intimacy
- boundary-policy block outranks planner availability and S2 readiness

### 6.3 Planner tests

Add tests for:

- act normalized/rejected when outside domain whitelist
- await contract clamped to domain max urgency
- forbidden contract kinds blocked by domain policy
- outing-offer disabled by domain policy even if turn goals would otherwise allow it

### 6.4 Engine tests

Add tests for:

- domain-policy audit visibility on `kernel_entry`
- proactive_authorized rejection when creator consent blocks it
- `creator_adult` permissive cases still working when explicitly allowed

## 7. Explicitly Out Of Scope

This slice does **not** implement:

- full tool/media domain policy
- full public-life domain policy
- full S2 route-family separation (`sfw_route_policy` vs `adult_route_policy`)
- broader public dispatch/public export consent policy
- a generalized enterprise policy service
- non-limited full private-chat takeover

Those remain later slices.

## Approaches Considered

### A. Static per-domain constants with direct calls from engine/planner

Pros:

- smallest code change

Cons:

- spreads policy logic across modules
- weak auditability
- hard to evolve toward creator-consent runtime authority

Reject.

### B. Central resolver + compact resolved policy object

Pros:

- smallest approach that still matches spec authority order
- keeps entry/planner/proactive checks aligned
- easy to audit

Cons:

- introduces one more object to thread through

Recommended.

### C. Full policy framework now

Pros:

- closer to eventual architecture

Cons:

- too large for the current limited-path hardening slice

Reject.

## Recommended Next Slice After This Design

Implement the resolver/gate in the limited path only, then:

1. enforce planner act whitelisting by domain
2. enforce await-contract hard limits by domain
3. enforce creator-consent/proactive-intimacy authority on proactive admission
4. expose policy audit fields on `kernel_entry`

## Bottom Line

The current codebase already knows **which domain** it is in. It does not yet have a real answer for **what that domain is allowed to do**.

This slice should add exactly that missing authority layer for the limited path:

- small resolver
- explicit creator-consent runtime input
- entry/planner/proactive integration
- tests proving policy outranks planner and S2

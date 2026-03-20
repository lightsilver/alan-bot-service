# Alan Behavior Engine PRD Gap Analysis

Date: 2026-03-11

## Scope

This analysis compares the current engine mainline implementation against `docs/debug/specs/alan-behavior-engine-dev-spec.md` after the limited `proactive_authorized` rollout landed in commit `0c64bba`.

Important framing:

- This is judged against the **actual current engine mainline**, not the long-term end state implied by the full spec.
- “Fully covered” below means **fully covered for the current V1 limited-path scope**, not necessarily for the full private-chat takeover or all future product surfaces.
- The repo’s current freeze still applies: do not reopen `/api/v1`, legacy `/soulvai/*`, or broad fallback cleanup as primary convergence targets.

## Executive Summary

### Fully covered enough for the current V1 limited path

- Section 4: runtime state schema
- Core limited-path parts of Section 6: `user_message`, `direct_message`, `proactive_authorized`, and `heartbeat` distinction
- Core limited-path parts of Section 8: planner output shape, act resolution, normalization, and audit surface for the implemented V1 acts
- Core limited-path parts of Section 9: planner-first S2 prompt, validation, and constrained execution
- Core limited-path parts of Section 11: trigger-dependent failure behavior for reactive limited mode and proactive drop semantics
- Core limited-path parts of Section 12: trace and audit visibility for kernel entry, planner rule, content frame, and failure reason

### Biggest remaining gaps

- Domain policy and creator-consent enforcement are still much thinner than the spec
- Section 10 regression matrix is only partially realized
- Full trigger-matrix coverage beyond the current limited trigger slice is incomplete
- Tool/media/outing/public-life execution is only partially integrated into the behavior kernel contract
- Character compilation/import and broader public-life contracts are only partially realized

## 1. Spec Areas Now Fully Covered

### 1.1 Runtime state contract

**Spec:** Section 4  
**Status:** Fully covered for current V1 execution

Implemented now:

- canonical runtime state shape
- typed state store/bootstrap
- temporal context, relationship profile, personality profile, goal stack, emotion state, cognitive modifiers, threshold overrides, await contract
- state read/write on both workspace-backed and PG-backed paths

Why this counts as covered:

- the schema is no longer hypothetical
- active modules read and mutate the intended fields
- tests exercise real state transitions on the limited path

### 1.2 Planner contract for current V1 limited acts

**Spec:** Section 8.3 through 8.13  
**Status:** Fully covered for the currently implemented V1 limited act set

Implemented now:

- explicit `ReplyBehaviorPlan` shape
- ordered `ACT_TYPE_RULES`
- single-source rule resolution
- builders for all 11 current V1 acts
- normalization rules before S2
- proactive-specific normalization and allowlist
- explainability via rule id, rule summary, reason family, stability band, content frame, decision basis

### 1.3 Planner-first limited S2 contract

**Spec:** Section 9.3 through 9.13  
**Status:** Fully covered for current limited-mode execution

Implemented now:

- fixed prompt skeleton
- compact identity/state grounding
- planner blueprint injection
- explicit delivery/length/question/topic/submission/accusation/ending rules
- structural validation
- semantic-risk gate
- content-frame mismatch gate
- proactive no-fallback drop behavior

### 1.4 Limited-path failure semantics

**Spec:** Section 11.7 through 11.10  
**Status:** Fully covered for the currently implemented limited trigger slice

Implemented now:

- user-facing limited path can fail closed into safe fallback
- proactive limited path drops instead of emitting fake degraded text
- ghost await-contract prevention
- false `last_character_message_at` prevention
- delivery-commit gating for state mutation
- proactive retelling hook consumption now waits for successful delivery

### 1.5 Limited-path observability

**Spec:** Section 12.3, 12.4, 12.8, 12.9  
**Status:** Fully covered for current internal debugging needs

Implemented now:

- `kernel_entry` audit on engine results and traces
- limited rule/act/stance summaries
- failure visibility for semantic/content-frame blocks
- internal runtime/public-profile/control-plane debug routes

## 2. Remaining Gaps By Priority

## 2.1 Critical For V1 Limited Path

These are the most credible next-slice candidates if the goal is to make the V1 limited path spec-complete enough to stabilize.

### A. Domain policy is still under-enforced

**Spec sections:** 7.8 through 7.16  
**Category:** Critical for V1 limited path

Gap:

- current entry uses coarse `policy_allows_entry` and proactive consent booleans
- there is not yet a first-class domain-policy enforcement layer that concretely governs:
  - capability whitelist by domain
  - S1 domain policy
  - planner whitelisting by domain
  - await-contract hard limits by domain
  - hard boundary policy precedence
  - creator-consent policy as a real runtime authority

Why critical:

- the spec places domain policy above trigger policy, planner, and S2
- proactive and intimate behavior safety depends on this layer being real, not only implied

Recommended next slice:

- build a real domain-policy resolver/gate for the limited path
- make creator-consent and proactive-intimacy permissions explicit runtime inputs rather than ad hoc metadata booleans

### B. Regression matrix is still too thin

**Spec sections:** 10.1 through 10.8  
**Category:** Critical for V1 limited path

Gap:

- only a small subset of the spec’s case matrix is encoded as golden/regression coverage
- the spec explicitly expects more than the current small mandatory set
- proactive-specific regressions remain thin compared with the spec’s risk surface

Why critical:

- the limited path is now broad enough that behavior drift is a realistic mainline risk
- without more deterministic regressions, future act/rule changes will be difficult to trust

Highest-value missing regressions:

- proactive after repeated non-response / initiative-habit collapse
- high-conflict personality under proactive authorization
- more failure-node coverage tied to trigger class
- more direct validation of await-contract lifecycle edges

### C. Trigger matrix coverage is still selective

**Spec sections:** 6.4 through 6.8  
**Category:** Critical for V1 limited path

Gap:

- `user_message` and `proactive_authorized` are now meaningful
- `direct_message` is partly supported by helper code and current engine branch logic, but it is not a separately hardened first-class rollout surface
- other rows in the trigger matrix remain mostly policy text rather than execution reality

Why critical:

- the spec treats trigger separation as a hard control-plane boundary
- as soon as more traffic classes enter the kernel, this gap becomes a correctness issue, not just a roadmap issue

Recommended next slice:

- explicitly decide whether `direct_message` is in or out for V1 limited completion
- if in, harden tests and failure semantics to the same level as `user_message`

## 2.2 Needed For V1 But Lower Priority

These matter for V1 completeness, but they are less urgent than the three items above.

### D. Field ownership is documented more strongly than it is enforced

**Spec sections:** 5.1 through 5.6  
**Category:** Needed for V1 but lower priority

Gap:

- the module boundaries mostly exist in practice
- but ownership discipline is not yet strongly encoded as explicit enforcement or invariant checks

Example:

- there is no single generic ownership validation layer proving that only the owning subsystem mutates each field class

### E. Planner optional blocks are structurally present but not fully executed

**Spec sections:** 8.8 through 8.10  
**Category:** Needed for V1 but lower priority

Gap:

- `tool_orchestration_blueprint`, `media_payload_blueprint`, and `outing_offer_blueprint` exist in the plan shape
- but real limited-path execution still focuses on text-only constrained replies
- public dispatch exists in parts of the bridge/public-life path, but not as a fully generalized behavior-kernel execution contract

### F. S2 dynamic input surface is still intentionally reduced

**Spec sections:** 9.4 through 9.6  
**Category:** Needed for V1 but lower priority

Gap:

- planner-first prompting is real
- but optional context inputs such as richer tool result context, broader history shaping, and more complete delivery cleanup are still intentionally reduced

This is acceptable for current limited mode, but it is not full Section 9 parity.

### G. Failure-policy node coverage is broader in spec than in real orchestration

**Spec sections:** 11.4 through 11.8  
**Category:** Needed for V1 but lower priority

Gap:

- the failure-policy table is specified in detail
- current limited orchestration exercises only the subset relevant to the current trigger slice and no-tool flow
- tool failure, orchestration failure, and broader internal-trigger failure paths are not equally realized in mainline execution

### H. Observability replay/state-injection surfaces are still partial

**Spec sections:** 12.5 through 12.11  
**Category:** Needed for V1 but lower priority

Gap:

- debug traces and compare/runtime/public-profile routes exist
- but full replay APIs, state injection contract, override contract, and determinism envelope are not all equally mature

### I. Capability status / checkpoint docs lag implementation

**Spec sections:** not a spec gap, but a planning gap  
**Category:** Needed for V1 but lower priority

Gap:

- `docs/engine/alan-engine-capability-status.md` still describes proactive-authorized as deferred
- mainline reality is now ahead of that document

This is not a runtime risk, but it will cause planning drift if not updated.

## 2.3 Future Phase

These are real spec gaps, but they should not drive the next limited-path slice.

### J. Full private-chat kernel takeover

**Spec sections:** broad cross-section, especially 6 through 11  
**Category:** Future phase

Gap:

- the system still runs as a limited enforcement/control layer rather than the full private-chat core

### K. Domain-policy-complete tool/media execution

**Spec sections:** 7.10, 8.8, 8.9, 9.5  
**Category:** Future phase

Gap:

- general tool execution, media payload execution, and domain-scoped tool policy are not yet behavior-kernel-complete

### L. Character compilation and import contract

**Spec sections:** 13.1 through 13.16  
**Category:** Future phase

Current state:

- bootstrap, package compilation, control-plane debug summary, and public-profile projection exist

Remaining gap:

- the broader commissioning/review/import/publish workflow in Section 13 is much larger than today’s implemented engine mainline

### M. Full public life, moments, and plaza contract

**Spec sections:** 14.3 through 14.14  
**Category:** Future phase

Current state:

- public-life persistence
- dispatch/retelling hook bridge
- plaza/public-profile read-model surfaces

Remaining gap:

- the full narrative dispatch, topology, salience, public safety/privacy, and commissioning dependency contract is only partially realized

## 3. Section-By-Section Coverage Snapshot

| Spec Section | Current Coverage | Notes |
|---|---|---|
| `4. Runtime State Schema` | Fully covered | Real schema/store/bootstrap exists and is actively mutated by runtime modules |
| `5. Field Ownership` | Partial | Boundaries exist, explicit enforcement still light |
| `6. Trigger Policy Matrix` | Partial | Current implemented rows are strong; full matrix is not |
| `7. Domain Policy Layer` | Partial | Biggest safety/policy gap remaining for V1 |
| `8. Reply Behavior Planner` | Mostly covered | Fully strong for current limited act set; optional execution blocks still partial |
| `9. S2 Execution Contract` | Mostly covered | Strong for limited planner-first path; richer dynamic inputs still reduced |
| `10. Test / Regression Matrix` | Partial | Needs a larger regression build-out |
| `11. Failure Policy Matrix` | Mostly covered | Strong for current limited trigger slice, not all nodes/surfaces |
| `12. Observability / Debugging` | Mostly covered | Good trace/audit surface; replay/injection still partial |
| `13. Character Compilation / Import` | Partial | Bootstrap/control-plane pieces exist, broader workflow does not |
| `14. Public Life / Plaza` | Partial | Persistence and retelling bridge exist, full contract is larger |

## 4. Recommended Priority Order

If the goal is to choose the next implementation slice for the engine mainline, the best order is:

1. Domain policy hardening for the limited path
2. Regression matrix expansion from Section 10
3. Explicit `direct_message` decision: either fully harden it for V1 limited or explicitly defer it
4. Field-ownership / invariants tightening
5. Broader observability and replay/state-injection work

## 5. Bottom Line

The core behavior-kernel limited path is now real enough that the remaining work is no longer “make the planner exist” or “make S2 exist.”

The highest-value remaining gaps are now:

- policy authority
- regression depth
- trigger-class completeness

Everything else is either a second-order V1 hardening task or clearly future-phase product architecture.

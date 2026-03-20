Date: 2026-03-12

# Field Ownership And Invariants Design

## Goal

Harden Section 5 field ownership for the current limited behavior-kernel path without redesigning the runtime state system.

This slice should:

1. make the real current writers explicit,
2. add enforceable ownership checks for the highest-risk fields,
3. preserve the existing planner-first limited-path architecture,
4. stay narrow enough to implement with tests first in one follow-up slice.

Recommended approach:

- add a centralized runtime ownership assertion layer for limited-path state transitions,
- keep the existing modules and sequencing,
- treat `last_state_settled_at` as a secondary guarded field in the same mechanism,
- avoid a full typed patch/effect-system rewrite in V1.

## 1. Current Code Audit

## 1.1 Current writer map in practice

The limited path already has a de facto ownership split, but it is enforced mostly by convention.

Current audited writers:

| State area | Current writer(s) in code | Notes |
| --- | --- | --- |
| `schema_version`, defaults, bootstrap values | `src/behavior/state/store.ts`, `src/behavior/state/bootstrap-from-package.ts` | Bootstrap only |
| `identity.*` | bootstrap/store hydration | metadata only |
| `temporal_context.last_user_message_at` | `src/behavior/intake/state-ingestion.ts` | stamped on accepted user/direct turns |
| `temporal_context.turn_count` | `src/behavior/intake/state-ingestion.ts` | increments on accepted user/direct turns |
| `temporal_context.last_character_message_at` | `src/behavior/delivery/commit.ts` | stamped only on commit success |
| `temporal_context.awaiting_reply_from` | `src/behavior/await-contract/manager.ts` | mirror of `await_contract` |
| `temporal_context.interaction_momentum` | `src/behavior/time-sync/index.ts`, `src/behavior/event-processor/index.ts` | already dual-owned in practice |
| `temporal_context.last_state_settled_at` | `src/behavior/time-sync/index.ts`, `src/server/behavior-kernel-limited-entry.ts`, `src/server/behavior-public-life-bridge.ts` | secondary field, currently orchestration-written |
| `relationship_profile.trust_score` | `src/behavior/time-sync/index.ts`, `src/behavior/event-processor/index.ts` | bounded locally by clamp |
| `relationship_profile.safety_score` | `src/behavior/time-sync/index.ts`, `src/behavior/event-processor/index.ts` | bounded locally by clamp |
| `relationship_profile.rupture_load` | `src/behavior/time-sync/index.ts`, `src/behavior/event-processor/index.ts` | bounded locally by clamp |
| `relationship_profile.initiative_habit` | `src/behavior/event-processor/index.ts` | no Time Sync write today |
| `relationship_profile.familiarity_score` | no active limited-path runtime writer today | bootstrap/read-only in practice |
| `relationship_profile.attachment_score` | no active limited-path runtime writer today | bootstrap/read-only in practice |
| `relationship_profile.power_dynamic` | no active limited-path runtime writer today | bootstrap/read-only in practice |
| `current_emotion_state.*` | `src/behavior/time-sync/index.ts`, `src/behavior/event-processor/index.ts` | out of current hardening priority |
| `cognitive_modifiers[*]` | `src/behavior/time-sync/index.ts` | time decay/add/remove |
| `goal_stack.*` | bootstrap/goal runtime plumbing | not part of this slice |
| `threshold_overrides.*` | bootstrap/policy plumbing | not part of this slice |
| `await_contract` | `src/behavior/await-contract/manager.ts`, indirectly from `src/behavior/delivery/commit.ts` via manager helpers | staged in delivery, activated/resolved/expired via helpers |
| persistence of whole state | `RuntimeStateStore.saveState()` implementations | persists any fully-shaped state without ownership proof |

## 1.2 Real limited-path flow today

Reactive limited flow:

1. load state,
2. ingest turn,
3. process event,
4. orchestration stamps `last_state_settled_at`,
5. save whole state,
6. plan/S2,
7. begin delivery attempt,
8. on delivery success, commit delivery and save whole state.

Proactive limited flow:

1. load state,
2. run Time Sync,
3. save whole state,
4. plan/S2,
5. on delivery success, commit delivery and save whole state.

This means the system already behaves as if ownership exists, but the final persistence boundary accepts broad mutable state objects.

## 2. What Spec Section 5 Requires

Spec Section 5 requires:

1. every field has one owning updater, except explicitly resolved dual-owner cases,
2. modules may read broadly but write narrowly,
3. S1 and S2 remain pure with respect to persistent runtime state,
4. all persisted updates pass through a bounded merge/apply layer,
5. if two modules affect one field, one must be primary owner and the other emits hints only,
6. critical temporal and lifecycle fields obey strict semantics:
   - `turn_count` is monotonic,
   - `last_user_message_at` is written only when user-originated input is accepted,
   - `last_character_message_at` is written only after committed outgoing delivery,
   - `await_contract` is materialized by dedicated contract logic,
   - `awaiting_reply_from` must mirror `await_contract`,
   - relationship state is not silently mutated by planning or delivery.

Section 5 already documents the intended ownership matrix. The gap is enforcement, not missing design.

## 3. Where Current Code Is Weak Or Violates The Boundary

## 3.1 Whole-state persistence has no ownership proof

Both in-memory and PG-backed stores accept a complete `RuntimeState` and persist it directly. There is no generic diff check proving that the caller only changed fields it owns.

This is the main Section 5 gap.

## 3.2 Orchestration code directly mutates a runtime field

`src/server/behavior-kernel-limited-entry.ts` and `src/server/behavior-public-life-bridge.ts` directly set `temporal_context.last_state_settled_at`.

This field is not one of the user-specified critical fields, but it is still a real state mutation happening outside a dedicated state module. It should be included as a secondary guarded field so the mechanism stays coherent.

## 3.3 Module outputs are full mutable states, not bounded deltas

`ingestMergedUserTurn()`, `runTimeSync()`, `processIncomingEvent()`, and delivery commit helpers all return full cloned states. That is workable, but it means accidental cross-boundary writes are structurally easy.

## 3.4 Cross-field invariants are only local, not generic

Current code clamps individual relationship fields and uses await-contract helpers, but there is no central assertion for:

- `turn_count` monotonicity,
- no proactive mutation of `turn_count` or `last_user_message_at`,
- no false advance of `last_character_message_at`,
- `await_contract` and `awaiting_reply_from` consistency,
- relationship fields staying within the owner allowlist for each phase.

## 3.5 Delivery commit is acceptable but weakly encoded

`src/behavior/delivery/commit.ts` stamps `last_character_message_at` and activates the staged contract via await-manager helpers.

This is not a severe architectural problem for V1, but the allowed field changes should be asserted explicitly so delivery does not become a silent cross-boundary writer later.

## 4. Approaches Considered

## 4.1 Full typed patch/effect system

Introduce per-module patch objects, branded writers, and a single apply engine that materializes state.

Pros:

- strongest ownership encoding,
- easier long-term proof of allowed mutations.

Cons:

- large refactor across intake, Time Sync, Event Processor, delivery, and persistence,
- too much churn for the current V1 hardening slice.

Decision: reject for now.

## 4.2 Runtime ownership assertions on protected fields

Keep current modules returning full states, but add a central diff/assertion layer that checks protected fields before persistence or module handoff.

Pros:

- smallest change that materially enforces Section 5,
- easy to target the limited path first,
- compatible with both workspace and PG state stores,
- easy to expand later.

Cons:

- runtime rather than compile-time enforcement,
- not as elegant as a full patch model.

Decision: recommend this approach.

## 4.3 Type-only read/write wrappers

Use TypeScript narrowing or `Readonly` wrappers without runtime diff checks.

Pros:

- low ceremony in source code.

Cons:

- weak against accidental mutation after clone,
- does not protect persistence boundaries,
- insufficient for invariant enforcement.

Decision: not enough by itself.

## 5. Recommended V1 Design

## 5.1 Add a centralized ownership/invariant module

Suggested module:

- `src/behavior/state/ownership.ts`

Suggested responsibilities:

1. define protected field paths and allowed owners,
2. diff protected fields between `before` and `after`,
3. assert that only allowed fields changed for a given owner,
4. enforce cross-field invariants on the protected set,
5. expose helpers that can be reused by unit and integration tests.

Suggested owner enum for the limited path:

- `bootstrap`
- `event_ingestion`
- `time_sync`
- `event_processor`
- `await_contract_manager`
- `delivery_commit`
- `event_settlement`

`event_settlement` exists only to cover the current `last_state_settled_at` orchestration write. It is explicitly secondary and should not grow into a general write bucket.

## 5.2 Protected field set for this slice

Primary protected fields:

- `temporal_context.turn_count`
- `temporal_context.last_user_message_at`
- `temporal_context.last_character_message_at`
- `await_contract`
- `temporal_context.awaiting_reply_from`
- all of `relationship_profile.*`

Secondary protected field included for consistency:

- `temporal_context.last_state_settled_at`

Rationale:

- these are the most behaviorally dangerous fields to corrupt,
- they are the fields most directly tied to the current limited-path safety model,
- they map directly to the user-requested critical list plus the one adjacent settlement field.

## 5.3 Allowed writers in the assertion layer

Recommended protected-field matrix for limited V1:

| Field | Allowed owner(s) |
| --- | --- |
| `temporal_context.turn_count` | `event_ingestion` |
| `temporal_context.last_user_message_at` | `event_ingestion` |
| `temporal_context.last_character_message_at` | `delivery_commit` |
| `temporal_context.awaiting_reply_from` | `await_contract_manager`, `delivery_commit` |
| `await_contract` | `await_contract_manager`, `delivery_commit` |
| `relationship_profile.trust_score` | `time_sync`, `event_processor` |
| `relationship_profile.safety_score` | `time_sync`, `event_processor` |
| `relationship_profile.rupture_load` | `time_sync`, `event_processor` |
| `relationship_profile.initiative_habit` | `event_processor` |
| `relationship_profile.familiarity_score` | none in current limited V1 runtime |
| `relationship_profile.attachment_score` | none in current limited V1 runtime |
| `relationship_profile.power_dynamic` | none in current limited V1 runtime |
| `temporal_context.last_state_settled_at` | `time_sync`, `event_settlement` |

Notes:

- allowing `delivery_commit` on `await_contract` is a pragmatic V1 allowance because commit currently activates the staged contract through await-manager helpers,
- if later refactored, ownership can tighten to `await_contract_manager` only,
- relationship fields with no active writer should fail assertions if changed anywhere on the limited path.

## 5.4 Cross-field invariants to enforce

The assertion layer should check not only ownership but also the following invariants:

1. `turn_count` may only stay the same or increase by exactly 1 on accepted reactive ingestion.
2. `turn_count` must not change on `proactive_authorized`, planning, S2, or delivery commit.
3. `last_user_message_at` may only advance on accepted `user_message` or `direct_message`.
4. `last_user_message_at` must not change on proactive runs.
5. `last_character_message_at` may only advance during delivery commit.
6. `last_character_message_at` must not advance on failed or dropped delivery paths.
7. `await_contract` and `temporal_context.awaiting_reply_from` must remain synchronized after any allowed write.
8. `relationship_profile.*` must remain in range after every asserted transition.
9. `familiarity_score`, `attachment_score`, and `power_dynamic` must remain unchanged on the current limited path unless future ownership is explicitly added.
10. `last_state_settled_at` may advance only in Time Sync or the explicit event-settlement handoff.

## 5.5 Integration points

This should be integrated at the module boundaries that already exist, not at every property assignment.

Recommended call sites:

1. after `ingestMergedUserTurn()` returns, assert `event_ingestion`,
2. after `processIncomingEvent()` returns, assert `event_processor`,
3. after `runTimeSync()` returns, assert `time_sync`,
4. when `last_state_settled_at` is stamped in reactive orchestration, assert `event_settlement`,
5. inside delivery commit flow, assert `delivery_commit` from attempt base to committed state,
6. optionally in await-manager helpers for unit-level precision, but not required for the first slice if delivery/integration assertions already cover the transitions.

The persistence stores should stay simple. They should not own business logic. The ownership assertion should happen before `saveState()`, not inside storage backends.

## 5.6 Why runtime assertions are the right MVP

This gives the limited path a real bounded apply discipline without forcing every module to emit patch objects first.

It also catches the class of regressions that matter most right now:

- accidental proactive mutation of reactive counters,
- accidental delivery-time relationship mutation,
- accidental planner/S2 state mutation,
- accidental expansion of relationship writers,
- future edits that silently desynchronize await state.

## 6. Test Coverage Requirements

## 6.1 Ownership assertion unit tests

Add focused tests for the new ownership module:

1. allowed ingestion update passes for `turn_count` and `last_user_message_at`,
2. ingestion touching relationship fields fails,
3. Time Sync touching `initiative_habit` fails under current V1 rules,
4. Event Processor touching `attachment_score` or `familiarity_score` fails,
5. delivery commit touching `last_user_message_at` or relationship fields fails,
6. await-contract/awaiting-reply divergence fails,
7. out-of-range relationship scores fail,
8. `last_state_settled_at` passes only for `time_sync` and `event_settlement`.

## 6.2 Existing module integration tests to extend

Extend current limited-path tests to prove invariants through real flows:

1. reactive limited entry still increments `turn_count` and stamps `last_user_message_at`, but no protected out-of-owner fields move before delivery,
2. proactive limited entry leaves `turn_count` and `last_user_message_at` unchanged,
3. successful delivery commit advances `last_character_message_at` and activates contract only on commit,
4. failed proactive delivery leaves `await_contract` inactive and `last_character_message_at` unchanged,
5. await resolution on reactive reply keeps `awaiting_reply_from` mirrored correctly,
6. relationship fields that are currently read-only on limited V1 remain unchanged across representative flows.

## 6.3 Regression intent

The goal is not only to test the new helper in isolation. At least one negative-path integration test should prove that a forbidden protected-field mutation throws or fails fast instead of silently persisting.

## 7. Implementation Notes For The Follow-up TDD Slice

Recommended implementation order:

1. add ownership diff/assertion tests first,
2. implement `ownership.ts`,
3. wire assertions into reactive entry, proactive entry, delivery commit, and public-life bridge reactive settlement,
4. update integration tests for the protected-field invariants,
5. run the targeted limited-path suite,
6. run broader release-gate verification after code approval.

## 8. Out Of Scope

This design does not attempt to:

1. redesign all state mutations into a full patch/effect system,
2. harden legacy `/api/v1` or legacy `/soulvai/*` paths,
3. broaden ownership enforcement to tool/media/outing/public-life optional execution beyond the current limited-path state seam,
4. redesign the store interfaces,
5. add compile-time-only ownership proofs across the whole repo,
6. change planner authority order or failure semantics,
7. expand which relationship fields actually drift in V1.

## 9. Decision Summary

The minimum viable Section 5 hardening is to add a centralized runtime ownership assertion layer around limited-path state transitions.

That gives V1 a real enforcement point for:

- `turn_count`,
- `last_user_message_at`,
- `last_character_message_at`,
- `await_contract`,
- `awaiting_reply_from`,
- `relationship_profile.*`,
- and, secondarily, `last_state_settled_at`.

It preserves the current architecture, catches the most dangerous cross-boundary mistakes, and is small enough to implement next with TDD.

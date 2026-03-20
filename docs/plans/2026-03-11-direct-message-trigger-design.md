# Direct Message Trigger Design

Date: 2026-03-11

## Goal

Decide how `direct_message` should be treated on the behavior-kernel mainline and define the exact hardening work needed so it is no longer a partially wired trigger class.

This document is scoped to the current limited path only.

## 1. Current Direct Message Support Audit

Current state is inconsistent: `direct_message` exists in many lower-level contracts, but it is not fully admitted and hardened as a first-class limited-path trigger.

### 1.1 What already exists

- Spec rows and failure policy already treat `direct_message` as a user-facing trigger class aligned with `user_message`.
- Core runtime/intake code supports it:
  - `turn-assembler.ts`
  - `state-ingestion.ts`
  - `event-processor/index.ts`
  - `message-inbox.ts`
- Planner type signatures accept it:
  - `trigger: 'user_message' | 'direct_message' | 'proactive_authorized'`
- Limited S1 adapter accepts it.
- Failure-policy logic already groups `direct_message` with `user_message`.
- PG adapter limited-path orchestration already includes:
  - `user_message` or `direct_message`
  - limited entry runner call with the right trigger mapping

### 1.2 What is not yet hardened

- `entry-guard.ts` currently only supports:
  - `user_message`
  - `proactive_authorized`
- Local `engine.ts` limited-path routing still gates only on `user_message` for the reactive limited path.
- Planner act rules mostly use `input.trigger === 'user_message'` for newer soft-act branches, which means `direct_message` will not behave equivalently even if admitted.
- There is no direct-message-specific regression or engine test coverage comparable to `user_message`.

### 1.3 Current practical result

Today `direct_message` is:

- structurally known by the lower layers
- partially wired in PG orchestration
- not consistently admitted as a real limited-path trigger

That is exactly the kind of half-support that invites silent drift.

## 2. Spec Requirements

Relevant spec sections:

- 6.4 Trigger Matrix
- 6.5 Trigger Semantics
- 6.6 Await Contract Permissions
- 6.7 Delivery Scope Rules
- 11.7 through 11.10 Failure Policy

### Direct requirements from the spec

`direct_message` in phase 1:

1. is treated similarly to `user_message`
2. must pass through Time Sync, S1, and Planner
3. may run S2
4. may create await contracts
5. uses `recover_then_error`, not proactive-style drop semantics
6. may have channel-specific style differences later, but not different failure semantics in phase 1

This means the spec does **not** support leaving `direct_message` as a hidden semi-trigger indefinitely.

## 3. Decision

Recommendation: **fully harden `direct_message` for the V1 limited path**.

Why:

1. The spec explicitly groups it with `user_message` in phase 1.
2. The repo already carries substantial partial support.
3. The implementation delta is much smaller than the proactive-authorized rollout was.
4. Deferring it would require more guard logic and documentation to prevent a misleading “supported in some places” state.

Rejected alternative: explicit defer

Why reject:

- the codebase is already too close to support to justify a defer stance
- defer would mean spending work on fencing off a path that the spec already expects to exist

## 4. Required Changes If Hardened

## 4.1 Entry guard

`src/behavior/entry-guard.ts`

Changes:

- admit `direct_message` the same way `user_message` is admitted in limited mode
- keep the same high-level reject-reason vocabulary
- keep direct_message under user-facing failure semantics, not proactive semantics

Expected rule:

- `user_message` and `direct_message`
  - same limited-path admission posture
- `proactive_authorized`
  - still distinct, limited-only, drop-on-failure

## 4.2 Planner

`src/behavior/planner/index.ts`

Current issue:

- many newer soft-act rules are hard-coded to `input.trigger === 'user_message'`

Hardening requirement:

- decide which act rules should apply to all user-facing private inbound triggers:
  - `user_message`
  - `direct_message`

Recommended rule:

- for the current limited path, `direct_message` should share the same act-resolution behavior as `user_message`
- do not invent channel-specific act restrictions in this slice

That means the trigger checks on newer soft-act branches should move from:

- `trigger === 'user_message'`

to:

- `trigger !== 'proactive_authorized'`
  or equivalent shared user-facing trigger check

## 4.3 Limited entry runner

`src/server/behavior-kernel-limited-entry.ts`

Good news:

- the runner already accepts `direct_message`
- merged-turn ingestion already supports it

Hardening need:

- make the direct-message path an explicitly tested first-class path rather than an accidental one

## 4.4 S2 execution

No major design change needed.

For this slice:

- `direct_message` should use the same planner-first limited S2 flow as `user_message`
- same validation
- same safe-template fallback posture as current reactive limited mode

Do **not** give `direct_message` proactive drop semantics.

## 4.5 Failure semantics

`src/behavior/failure-policy/index.ts`

Current state already matches the spec better than the runtime admission layer:

- `direct_message` is already user-facing in failure-policy resolution

Hardening need:

- make runtime orchestration actually consistent with that policy

Expected behavior:

- if limited direct-message execution fails in the same class as `user_message`, it should surface/react the same way
- not silently drop like proactive

## 4.6 Engine wiring

`src/server/engine.ts`
`src/storage/pg/clawti-engine.ts`

Required:

- include `direct_message` in the local-engine limited-path branch, not only the PG adapter branch
- keep session/domain resolution identical to `user_message`
- write the same `kernel_entry` audit shape
- allow chat-history/inbox integration to continue treating it as a user-facing inbound turn

## 5. If It Were Deferred

Not recommended, but if defer were forced, the repo would need explicit anti-footgun behavior:

1. entry guard must hard-reject `direct_message`
2. engines must never silently route `direct_message` into limited entry
3. PG adapter must stop partial support
4. capability docs must mark `direct_message` as explicitly deferred
5. tests must prove the rejection path

That would be cleaner than today’s mixed state, but worse than simply hardening it.

## 6. Comparison With Other Trigger Classes

### `user_message`

- strongest interactive trigger
- current reference implementation for reactive limited mode
- explicit structured-failure semantics

### `direct_message`

- should match `user_message` in phase 1
- currently differs only because the mainline hardening is incomplete
- channel/style differences, if any, are later work

### `proactive_authorized`

- distinct class
- post-evaluator trigger
- lower-pressure default
- drop-on-failure
- must remain separate from `direct_message`

### Practical rule

For V1 limited path:

- `user_message` and `direct_message` should share the same behavioral admission/failure class
- `proactive_authorized` should remain distinct

## 7. Test Coverage Requirements

### 7.1 Entry-guard tests

Add tests for:

- `direct_message` admitted in limited mode under the same readiness conditions as `user_message`
- unsupported triggers still rejected

### 7.2 Planner tests

Add tests showing that `direct_message` can route into:

- `emotional_bid`
- `reassurance_request`
- `open_question`
- `closure`
- `task_confirmation`
- `repair_bid`
- `protest_bid`
- `repair_acknowledgement`
- `withdrawal_marker`

The important point is not every branch individually unless needed, but at least enough tests to prove `direct_message` is no longer stuck outside the newer soft-act layer.

### 7.3 Limited-entry runner tests

Add tests that:

- run `direct_message` through `runBehaviorKernelLimitedEntry()`
- verify ingestion and state changes mirror `user_message`
- verify `rule_id` and plan audit are populated

### 7.4 Engine tests

Add tests for:

- local engine limited routing on `direct_message`
- PG adapter limited routing on `direct_message`
- safe-template fallback still used on reactive invalid output
- await-contract activation semantics match `user_message`

## 8. Explicitly Out Of Scope

This slice should **not** add:

- new channel-specific style prompts
- special direct-message-only act types
- new delivery transport behavior
- public-life differences
- proactive semantics crossover

## Bottom Line

`direct_message` should be **hardened**, not deferred.

The system already treats it like a real user-facing trigger in low-level plumbing and failure policy. The missing work is to make the admission, planner routing, engine orchestration, and tests consistent with that fact.

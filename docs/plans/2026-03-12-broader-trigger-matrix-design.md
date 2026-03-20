Date: 2026-03-12

# Broader Trigger Matrix Design

## Goal

Extend the behavior-kernel trigger matrix beyond the current implemented slice:

1. `user_message`
2. `direct_message`
3. `proactive_authorized`

This design focuses on the next trigger rows from Section 6 of `docs/debug/specs/alan-behavior-engine-dev-spec.md`, and maps them to the current entry guard, engine orchestration, planner, S2, and delivery stack.

The purpose is to decide:

1. which trigger rows can be implemented next using current limited runtime infrastructure,
2. which rows need only state-only/scheduler-only kernel handling,
3. which rows are blocked on infrastructure that does not yet exist.

## Current Implementation Baseline

Current behavior-kernel entry in:

- `src/behavior/entry-guard.ts`
- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

only admits:

1. `user_message`
2. `direct_message`
3. `proactive_authorized`

All other trigger types are currently rejected as `unsupported_trigger`.

Current runtime trigger enum in `src/types/actions.ts` includes:

1. `user_message`
2. `proactive_authorized`
3. `heartbeat`
4. `cron`
5. `direct_message`
6. `social_notification`
7. `fact_sync`
8. `system_event`

The spec additionally includes:

9. `monetization_event`

which is not yet present in the runtime trigger enum.

## Spec Rows Beyond The Current Implemented Slice

Section 6 requires behavior contracts for:

1. `heartbeat_tick`
2. `social_notification`
3. `system_event`
4. `fact_sync`
5. `cron`
6. `monetization_event`

The current code equivalent of `heartbeat_tick` is `heartbeat`.

## Design Principles

1. Not every trigger row should reuse the conversational limited runtime.
2. Internal scheduler/state-only triggers should get explicit kernel-aware handling rather than being treated as unsupported forever.
3. The trigger matrix should remain the authority for what stages a trigger may enter.
4. A trigger that is internal-only is still worth implementing if it now gets explicit audit semantics instead of a generic reject.

## Trigger-By-Trigger Audit

## 1. `heartbeat_tick` / current code `heartbeat`

### Spec contract

Section 6 says:

1. scheduler only
2. optional lightweight Time Sync
3. no S1
4. no Planner
5. no S2
6. no await contract
7. failure policy: `scheduler_skip`
8. internal only

### Current code

What already exists:

1. the engine has heartbeat/scheduler activity already
2. proactive evaluation already exists outside the kernel
3. trigger enum supports `heartbeat`
4. entry guard rejects it as unsupported

### Fit with current infrastructure

Very high.

No new planner/S2/delivery machinery is needed.

This row can reuse:

1. runtime state access
2. Time Sync
3. kernel audit surface
4. failure-policy router

### Required new infrastructure

None beyond explicit routing and audit handling.

### Recommendation

Implement next as a scheduler-only row:

1. accepted by entry guard in an internal/state-only mode,
2. may run lightweight Time Sync,
3. must not call S1 / Planner / S2,
4. must never create await contract,
5. records `scheduler_skip` policy semantics in audit.

## 2. `cron`

### Spec contract

Section 6 says:

1. scheduler only
2. optional lightweight Time Sync
3. no S1 / Planner / S2
4. no await contract
5. failure policy: `scheduler_skip`

### Current code

What already exists:

1. trigger enum supports `cron`
2. admin/debug flows can emit it
3. kernel entry rejects it as unsupported

### Fit with current infrastructure

Very high.

This is effectively the same implementation pattern as `heartbeat`.

### Required new infrastructure

None beyond explicit routing/audit.

### Recommendation

Implement in the same wave as `heartbeat`.

## 3. `fact_sync`

### Spec contract

Section 6 says:

1. pure internal state/memory synchronization
2. must run Time Sync
3. no S1 / Planner / S2
4. no await contract
5. failure policy: `state_only`

### Current code

What already exists:

1. trigger enum supports `fact_sync`
2. social/event mapping can emit it
3. memory/state subsystems exist
4. entry guard rejects it as unsupported

### Fit with current infrastructure

High.

This row can reuse:

1. runtime state load
2. Time Sync
3. internal audit

It should not reuse planner/S2.

### Required new infrastructure

No brand-new platform.

Only needs:

1. explicit state-only kernel routing,
2. audit semantics distinct from scheduler skip.

### Recommendation

Implement in Wave 1, but as a different internal mode than `heartbeat`/`cron`:

1. accepted row
2. Time Sync yes
3. no S1 / Planner / S2
4. no await contract
5. explicit `state_only` failure-policy semantics

## 4. `system_event`

### Spec contract

Section 6 says:

1. internal engine/admin/automation trigger
2. primarily state/context updates
3. S1 may be event-dependent
4. usually no Planner / S2
5. no await contract
6. failure policy: `state_only`

### Current code

What already exists:

1. trigger enum supports `system_event`
2. entry guard rejects it
3. there is no structured subtype model for system events

### Fit with current infrastructure

Medium.

The problem is not mechanics; it is semantics:

1. some system events may be pure state-only
2. some may need interpretation
3. the engine currently has no typed distinction between those subcases

### Required new infrastructure

Small but real:

1. a typed `system_event` subtype taxonomy or payload contract
2. a routing decision for:
   - state-only system events
   - S1-only system events
   - future promoted events

### Recommendation

Do not include in Wave 1.

Implement after Wave 1 as a dedicated event-dependent row once event subtypes exist.

## 5. `social_notification`

### Spec contract

Section 6 says:

1. emitted by social/event bus
2. must run Time Sync
3. may run S1
4. Planner/S2 are optional by policy
5. no await contract by default
6. default visibility internal unless promoted
7. failure policy: `retry_lite_then_drop`

### Current code

What already exists:

1. trigger enum supports `social_notification`
2. social event mapper emits it
3. social/event-bus infrastructure exists
4. kernel entry rejects it

### Fit with current infrastructure

Partial.

The current limited runtime assumes a user-message-like conversational turn:

1. user-turn ingestion
2. reply-oriented planner semantics
3. direct conversational delivery

That is not a clean default fit for social notifications.

### Required new infrastructure

Needs:

1. a promotion policy for when a social notification remains internal vs becomes visible
2. an internal event packaging path that is not the same as `user_message`
3. likely a distinct intake wrapper before planner promotion is allowed

### Recommendation

Defer until after Wave 1 and after `system_event` subtype work.

This row should not be forced through the current conversational limited path yet.

## 6. `monetization_event`

### Spec contract

Section 6 says:

1. commerce/billing integration source
2. may be promoted into S1/Planner only if domain policy allows it
3. no automatic await contract
4. visible only if explicitly promoted
5. failure policy: `retry_lite_then_drop`

### Current code

What already exists:

1. failure-policy router knows `monetization_event`
2. runtime trigger enum does not
3. no upstream commerce/event source exists in the engine

### Fit with current infrastructure

Low.

### Required new infrastructure

1. trigger added to runtime event model
2. upstream commerce integration or ingestion path
3. promotion policy and likely domain-goal integration

### Recommendation

Treat as blocked for now.

## Recommended Next Wave

## Wave 1

1. `heartbeat_tick` / `heartbeat`
2. `cron`
3. `fact_sync`

Why:

1. all three can be implemented honestly with the current runtime
2. none require planner or S2
3. they convert “unsupported trigger” into explicit matrix-aware internal handling
4. they improve control-plane correctness without widening user-visible behavior

## Wave 2

4. `system_event`

Dependency:

1. introduce a typed subtype/event-classification contract

## Wave 3

5. `social_notification`

Dependency:

1. internal-vs-visible promotion policy
2. alternate intake path

## Blocked / Later

6. `monetization_event`

Dependency:

1. upstream monetization infrastructure

## Mapping To Existing Components

## Entry Guard

File:

- `src/behavior/entry-guard.ts`

Needs:

1. explicit rows for the new internal triggers
2. acceptance modes beyond the current `full` / `limited` / `reject` assumptions
3. audit semantics that distinguish:
   - scheduler skip
   - state-only update

## Engine / PG Engine

Files:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

Needs:

1. explicit routing for Wave 1 triggers before conversational kernel branches
2. lightweight Time Sync/state path
3. no S1/planner/S2 invocation for those rows
4. audit population and failure-policy decision recording

## Failure Policy

File:

- `src/behavior/failure-policy/index.ts`

Status:

1. already supports `heartbeat_tick`, `cron`, `fact_sync`, `system_event`, `social_notification`, `monetization_event`
2. can be reused as-is once engine routing exists

## Planner / S2 / Delivery

Wave 1 rows should **not** enter these stages.

That is the key design constraint.

## Out Of Scope For Wave 1

1. promoting internal triggers into visible replies
2. await contracts for new rows
3. social notification conversationalization
4. monetization-aware behavior

## Decision Summary

The next trigger-matrix implementation slice should start with the non-conversational rows that can reuse current infrastructure honestly:

1. `heartbeat_tick` / `heartbeat`
2. `cron`
3. `fact_sync`

These should be implemented as explicit internal rows with:

1. Time Sync where allowed,
2. no S1/Planner/S2,
3. no await contract,
4. matrix-aware audit and failure-policy semantics.

`system_event` is next once event subtypes exist.

`social_notification` and `monetization_event` should wait until their promotion/upstream infrastructure is real.

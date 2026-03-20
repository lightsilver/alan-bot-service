# Behavior Kernel Entry Guard Design

## Goal

Add an explicit entry guard that decides whether an event may enter the new behavior-kernel path, based on hard safety, state, policy, and execution-readiness guarantees — not on short-term output comparison with legacy Alan or ST.

## Context

The new-version Alan engine already has:

- frozen-ish runtime state and state bootstrap
- event processor, planner, await-contract manager, delivery commit, and failure-policy modules
- S2 execution prompt/validation contracts
- public-life and public-profile side systems
- shared control-plane bootstrap flow and internal debug surface

What it does **not** yet have is a formal kernel entry boundary for the real private-chat path.

Right now, the system can still drift toward an implicit assumption that “if the kernel exists, events should just flow into it.” That would violate the spec's emphasis on:

- controllability
- auditability
- reliability
- explicit ownership and path discipline

## Philosophy Alignment

This design explicitly rejects the wrong acceptance model:

- it does **not** compare the new kernel against legacy Alan
- it does **not** compare the new kernel against ST
- it does **not** require the new kernel to produce more rhetorically impressive replies in the short term

Why:

- the new Alan architecture exists to improve long-horizon companionship, emotion continuity, relationship persistence, and growth perception
- short-term sharpness or “explosive” reply quality is not the acceptance standard for entry eligibility
- previous architecture decisions already suffered from over-optimizing toward short-term comparison targets

The entry guard therefore protects **correctness and experiential stability**, not short-term style competition.

## Core Principle

The entry guard is a **hard-guarantee event admission layer** for the new behavior kernel.

It answers:

1. is this event currently supported by the kernel path?
2. can the kernel path process it safely?
3. can the kernel path process it without violating state integrity, policy, or execution guarantees?

It does **not** answer:

- whether the reply is more dazzling than legacy/ST
- whether the language is more poetic or emotionally intense
- whether the short-term text quality is already globally superior

## Naming

Do **not** frame this as a “takeover gate.”

That name implies a legacy-vs-new competition model.

Preferred name:

- `Behavior Kernel Entry Guard`

This is a kernel self-protection boundary, not a comparative migration scorer.

## Recommended Output Shape

The entry guard should return a compact, auditable decision object:

- `accepted: boolean`
- `entry_mode: 'full' | 'limited' | 'reject'`
- `reject_reasons: string[]`
- `audit: { ... }`

This is preferable to a binary boolean because:

- rejection reasons must be visible
- the system must be able to support cautious, limited admission modes
- path selection should remain explainable in trace/debug output

## Controlled Reject Reasons

Start with a minimal engineering vocabulary:

- `mode_disabled`
- `unsupported_trigger`
- `runtime_state_unavailable`
- `planner_contract_unavailable`
- `s2_execution_unavailable`
- `policy_blocked`
- `state_integrity_risk`
- `execution_reliability_risk`

These are engineering and governance reasons only.

Do **not** add reasons like:

- `reply_not_better_than_legacy`
- `not_better_than_st`
- `quality_score_too_low`

Those would reintroduce the wrong product philosophy.

## Entry Modes

The first version should support three modes:

- `reject`
  - do not admit the event into the kernel path
- `limited`
  - admit the event into a constrained or shadow-safe subset of the kernel path
- `full`
  - admit the event into the intended kernel path

The entry mode is about execution admissibility, not qualitative superiority.

## Initial Trigger Scope

Phase 1 should only admit a narrow, high-value trigger set:

1. `user_message`
2. `proactive_authorized`

Do not widen to all triggers immediately.

Why:

- these are the most user-experience-critical surfaces
- they provide the strongest long-term companionship leverage
- they avoid coupling the first kernel admission slice to every compatibility and internal trigger family at once

## Guard Layers

### 1. Trigger Support Gate

Checks whether the trigger belongs to the current supported entry set.

Examples:

- `user_message` -> candidate
- `proactive_authorized` -> candidate
- anything else -> reject with `unsupported_trigger`

### 2. State Integrity Gate

Checks whether admitting this event would preserve runtime-state correctness.

Examples:

- runtime state is available and writable
- required identity/session fields are present
- await-contract lifecycle can be handled without corruption
- ownership rules remain coherent

### 3. Boundary & Policy Gate

Checks whether the event can legally/safely be handled under domain policy and boundary rules.

This is about legitimacy and safety, not style quality.

### 4. Execution Reliability Gate

Checks whether the kernel path is sufficiently complete for this event.

Examples:

- planner contract is available
- required execution path is present
- S2 execution path is available when needed
- failure/rollback rules for this event class are defined

## Placement in the Architecture

The entry guard should sit **above** planner/event-processor execution.

Why:

- planner and event-processor define behavior for admitted events
- the guard determines whether the event may enter that path at all
- this is path admission/orchestration, not domain cognition

Preferred module location:

- `src/behavior/entry-guard.ts`

`engine.run()` should consume it.

## Audit Requirements

Every admission decision should leave a minimal audit payload containing at least:

- trigger
- `accepted`
- `entry_mode`
- `reject_reasons`
- enough request identity to understand which session/user was affected

The audit payload exists so later debugging can answer:

- why this event was rejected
- why only limited admission happened
- which hard engineering condition is blocking broader rollout

## Non-Goals

This phase does **not** implement:

- side-by-side judging against legacy or ST
- rollout based on rhetorical quality competitions
- UI for admission control
- broad analytics or experimentation dashboards
- total replacement of the legacy path in one step

## Acceptance Criteria

1. Unsupported triggers are explicitly rejected.
2. Supported triggers are admitted only when hard guarantees pass.
3. Reject reasons are explicit and stable.
4. No admission decision depends on comparing short-term reply quality against legacy/ST.
5. Audit data is sufficient to explain every admission result.

## Recommended First Slice

1. introduce the pure entry-guard contract and tests
2. wire it into `engine.run()` as an admission decision point
3. record entry-guard audit metadata
4. keep unsupported/not-ready events out of the kernel path until explicit support is added

# Behavior Planner Act Resolution Design

## Goal

Extract the planner's current hard-coded act-type routing into an explicit `resolveActType()` step, so act selection becomes easier to audit, test, and extend without immediately rewriting the entire planner.

## Why now

The current planner still decides behavior with a nested `if/else` chain inside `planReplyBehavior()`. That is acceptable for the first few act types, but it is already becoming a scaling bottleneck:
- the decision logic is hidden inside plan assembly
- expanding act coverage means adding more builder branches directly in the planner body
- debugging "why did we choose this act?" is harder than it should be

We do **not** want a full planner rewrite in this slice. We only want to separate **act resolution** from **plan construction**.

## Non-goals

- no full decision-matrix system
- no major builder rewrite
- no new trigger support
- no proactive path expansion
- no runtime persistence changes

## Recommended approach

### Approach A: keep the if/else and just add comments
Reject. That improves readability a little, but it does not create a reusable or testable act-resolution layer.

### Approach B: extract `resolveActType()` and route builders through it (recommended)
This is the best next step.

Flow:
1. `planReplyBehavior()` computes `actType = resolveActType(...)`
2. a small switch or map turns `actType` into the current builder function
3. normalization and outing overlay remain unchanged

This gives us a clean seam for future evolution without destabilizing the planner.

### Approach C: immediately replace builders with a full decision table
Too large for the current slice. The direction may be right later, but it would slow the current kernel-integration track.

## Design

### 1. Introduce `resolveActType()`

Inputs:
- `state`
- `trigger`
- `interpretation`
- `retelling_hook`

Output:
- one allowed act type string for the current implemented subset

Initial supported act types in this slice:
- `retelling_update`
- `low_pressure_checkin`
- `repair_acknowledgement`
- `withdrawal_marker`

### 2. Preserve current behavior exactly first

The first extracted `resolveActType()` should preserve today's routing semantics:
- active retelling hook -> `retelling_update`
- `soft_approach` or `proactive_authorized` -> `low_pressure_checkin`
- `accept_repair_but_mark_hurt` -> `repair_acknowledgement`
- fallback -> `withdrawal_marker`

This is important: first extract the seam, then improve policy later.

### 3. Add direct unit tests for act resolution

The important gain in this slice is not new behavior, but direct tests that answer:
- given this stance and trigger, which act type is chosen?

This avoids future confusion when we expand beyond the current four paths.

### 4. Keep builder layer unchanged for now

Current builders remain:
- `buildRetellingPlan()`
- `buildSafeProactivePlan()`
- `buildRepairAcknowledgementPlan()`
- `buildDismissiveWithdrawalPlan()`

The only change is that `planReplyBehavior()` stops embedding routing logic directly.

## Testing strategy

Required tests:
1. retelling hook -> `retelling_update`
2. `soft_approach` -> `low_pressure_checkin`
3. `proactive_authorized` -> `low_pressure_checkin`
4. `accept_repair_but_mark_hurt` -> `repair_acknowledgement`
5. unknown/fallback stance -> `withdrawal_marker`
6. planner output remains identical to current behavior for existing cases

## Success criteria

This slice succeeds if:
- `planReplyBehavior()` no longer contains nested act-routing logic
- `resolveActType()` exists and is directly unit tested
- existing planner tests remain green
- no user-visible behavior regression is introduced in the currently implemented act types

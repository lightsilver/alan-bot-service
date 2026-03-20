# Proactive Authorized Path Design

Date: 2026-03-11

## Goal

Extend the behavior kernel limited path to support the `proactive_authorized` trigger without widening into full-mode side effects.

This design is intentionally narrow:

- limited mode only
- `soulvai2` mainline only
- no tool, media, or public-life side effects beyond what already exists
- no user-visible safe-template fallback for proactive sends

## Scope Decision

Recommended approach: add a dedicated limited proactive path instead of trying to reuse the current `user_message` limited entry flow unchanged.

Why:

1. `proactive_authorized` is a real conversational trigger in the spec, but it is not a user turn.
2. The current limited entry runner is built around merged user-turn ingestion and user-message S1 mapping.
3. Proactive failures have stricter semantics than reactive failures: drop and audit, not fake degraded text.

Rejected alternatives:

### A. Reuse the `user_message` limited path as-is

Reject because it would incorrectly:

- ingest a fake user turn
- advance `last_user_message_at`
- increment `turn_count`
- tempt fallback-to-template behavior that the spec forbids for proactive sends

### B. Widen proactive to full-mode behavior now

Reject because current priority is still limited enforcement. The spec and current capability notes already treat proactive rollout as later and higher-risk than `user_message`.

## Current Baseline

Today:

- the spec already defines `proactive_authorized` as a first-class trigger
- failure policy already treats `proactive_authorized` differently from `user_message`
- planner already accepts `proactive_authorized`
- regression case `BR-003` already models safe proactive growth
- entry guard still rejects `proactive_authorized`
- limited runtime orchestration is still hard-wired to `user_message`
- limited reply enforcement always falls back to a safe template, which is correct for the current `user_message` slice but wrong for proactive phase 1

So the gap is not planner awareness. The gap is safe admission and safe orchestration.

## 1. What `proactive_authorized` Means

Per spec Section 6.5, `proactive_authorized` means:

1. This is not a scheduler tick.
2. This is not raw proactive evaluation.
3. This is a proactive send event that has already passed the proactive evaluator.
4. It must still run Time Sync, S1, Planner, and optionally S2.
5. It may create an await contract, but defaults should stay lower-pressure.
6. If recovery fails, it must drop rather than emit fake degraded text.

For the limited path, the minimum preconditions are:

### Hard preconditions

- emitted only by the proactive evaluator, never by arbitrary HTTP or generic scheduler code
- evaluator winner is `fired = true` and `suggestedAction = "message"`
- proactive runtime policy has already passed:
  - cooldown
  - quiet-hours policy or explicit quiet-hours override
  - goal-policy suppression
- runtime state is available for the resolved `tenant_id + character_id + user_id + session_id`
- domain policy allows proactive contact for the current domain and creator-consent configuration
- no active user-target await contract is already open in a way that would create stacked pressure

### Runtime-micro preconditions

- resolved `user_id`
- resolved `session_id`
- resolved `domain_profile`
- authorization metadata carried into audit:
  - proactive trigger type
  - reason
  - confidence
  - trigger rank
  - goal context

### S1 precondition

The run must still produce a normal `EventInterpretationOutput`, but this should come from a proactive-specific S1 input surface, not the current legacy user-message mapper.

In other words: proactive still runs S1, but not as if a user just typed a message.

## 2. Which Acts Are Valid

For the limited proactive rollout, the valid act allowlist should be:

1. `low_pressure_checkin`
2. `retelling_update` only when an unconsumed `retelling_hook` exists

Rationale:

- The spec explicitly anchors proactive growth around `low_pressure_checkin` in `BR-003`.
- Current planner rules already make `retelling_update` outrank the proactive default when a pending hook exists.
- All other implemented acts are currently reactive or tension-bearing:
  - `emotional_bid`
  - `protest_bid`
  - `repair_bid`
  - `task_confirmation`
  - `open_question`
  - `reassurance_request`
  - `closure`
  - `repair_acknowledgement`
  - `withdrawal_marker`
- Those acts are valid on `user_message`, but they are too broad or too visible for the first proactive limited slice.

Design rule:

- if proactive planning resolves to anything outside `{ low_pressure_checkin, retelling_update }`, the proactive path must drop and audit rather than silently coerce it into another visible act

## 3. Entry Guard Behavior

`src/behavior/entry-guard.ts` should start treating `proactive_authorized` as a supported limited trigger, but not as a general trigger equivalent to `user_message`.

### Admission rule

- `user_message`
  - existing limited/full behavior stays unchanged
- `proactive_authorized`
  - may be admitted only to `limited`
  - must not unlock `full`

### Capability rule for proactive limited mode

- `state_update_allowed = true`
- `planner_allowed = true`
- `s2_execution_allowed = true`
- `public_life_side_effects_allowed = false`
- `tool_side_effects_allowed = false`
- `media_side_effects_allowed = false`

### Proactive-specific checks

The guard should apply stricter admission checks for `proactive_authorized` than for `user_message`:

1. authorization metadata must be present
2. runtime policy must already have authorized a message send
3. domain/consent policy must allow proactive contact
4. unresolved waiting pressure must not already be active
5. the dedicated proactive limited execution path must be available

### Reject semantics

Keep the current reject-reason vocabulary stable when possible:

- `unsupported_trigger`
- `policy_blocked`
- `runtime_state_unavailable`
- `state_integrity_risk`
- `execution_reliability_risk`

Do not explode the main reject-reason enum unless implementation proves it is necessary. Prefer a proactive audit subobject for details such as:

- `authorization_present`
- `cooldown_passed`
- `quiet_hours_passed`
- `goal_policy_passed`
- `consent_passed`
- `await_stack_clear`

This keeps the top-level contract small while still making proactive rejections explainable.

## 4. Planner Changes

The planner already has most of the right trigger semantics, but it should become more explicit for proactive limited mode.

### Keep

- pending `retelling_hook` outranks proactive default
- proactive trigger defaults toward `low_pressure_checkin`
- proactive should not route into withdrawal just because the stance looks hurt-leaning

### Change

#### 4.1 Separate proactive routing from generic soft-approach fallback

Current rule `proactive_or_soft_approach` mixes two concepts:

- reactive soft contact
- proactive contact

For explainability and future safety, proactive routing should become its own planner branch or post-resolution check. That makes it obvious in audit whether the act was chosen because:

- the user just sent a soft message, or
- the system initiated a proactive send

#### 4.2 Add proactive act allowlist enforcement

After act resolution, proactive limited mode should explicitly verify that the resolved act is in:

- `low_pressure_checkin`
- `retelling_update`

If not, planner execution should be treated as non-admissible for proactive send delivery.

#### 4.3 Add proactive normalization

For proactive limited mode, planner output should be normalized to the lower-pressure subset:

- delivery style defaults to `single`, `short_split`, or `minimal`
- no `burst_candidate`
- reply length remains `micro` or `short`
- `may_open_new_topic = false`
- `max_new_information_units <= 1`
- `max_emotional_intensity <= 2`
- `max_accusation_level = 0`
- low submission ceiling

For `low_pressure_checkin`, the existing builder already matches this shape well.

For `retelling_update`, the proactive path should keep the current soft retelling constraints and continue to avoid explicit pressure.

#### 4.4 Keep await-contract creation planner-governed, but stricter

The spec allows proactive triggers to create await contracts. Limited proactive should keep that, but only for low-pressure cases:

- `low_pressure_checkin`
  - allowed
  - urgency should stay `0` or `1`
- `retelling_update`
  - default `expects_reply = false`

No proactive act in this slice should create a medium- or high-pressure waiting contract.

## 5. Limited Entry And S2 Execution

### 5.1 Do not reuse user-turn ingestion

The proactive limited runner must not call the current user-turn ingestion flow.

It must not:

- merge fake user fragments
- advance `last_user_message_at`
- increment `turn_count`
- run the current user-message-only S1 adapter

That is the clearest state-integrity boundary in this design.

### 5.2 Recommended execution shape

Add a dedicated proactive limited execution branch, either as:

- a new runner such as `runBehaviorKernelLimitedProactiveEntry()`, or
- a trigger-aware refactor of the current limited entry module

Recommended behavior:

1. load runtime state
2. run Time Sync
3. load pending `retelling_hook`
4. build proactive S1 interpretation from authorization payload
5. resolve planner act
6. enforce proactive act allowlist
7. run planner
8. run live limited S2 if the act is eligible
9. validate structure, semantic risk, and content frame
10. if delivery succeeds, commit `last_character_message_at` and the await contract
11. if any send-stage failure occurs, silently drop and audit

### 5.3 S2 contract

S2 should remain planner-first and reuse the current limited S2 executor primitives:

- `src/server/behavior-kernel-limited-s2-execution.ts`
- `src/behavior/s2-execution/prompt.ts`
- `src/behavior/s2-execution/validator.ts`

But proactive needs one behavior difference:

- `user_message` limited mode may fall back to a safe template
- `proactive_authorized` limited mode must not

That means proactive limited execution should still use:

- live S2 generation
- structural validation
- semantic-risk gate
- content-frame mismatch gate

But the terminal failure behavior must be:

- no user-visible fallback reply
- no fake degraded proactive message
- drop and audit

### 5.4 Prompt shaping

The S2 prompt should include explicit proactive context so the model does not sound like it is answering a user question. In practice the prompt should signal:

- this is a proactive authorized send
- the act is low-pressure
- the user did not just ask for this message
- do not force a reply

This is especially important for `low_pressure_checkin`.

## 6. Safety Constraints

Proactive mistakes are more visible because the user did not ask for the message. The limited proactive path therefore needs tighter rules than the current reactive limited path.

### Hard safety rules

1. No safe-template fallback for user-visible proactive delivery.
2. No fallback to legacy reply text for proactive delivery.
3. No tool, media, outing-offer, or public-life side effects in this slice.
4. No proactive send while a user-target await contract is already active.
5. No proactive delivery if authorization metadata is incomplete.
6. No proactive act outside the limited allowlist.
7. No delivery commit unless the message was actually emitted.

### Behavioral safety rules

1. Default to low-pressure contact.
2. Keep reply budget small.
3. Avoid strong questions.
4. Avoid pressure, begging, blame, and emotional flooding.
5. Preserve personality without rewriting shy or inhibited characters into extroverted initiators.

### State safety rules

1. Time Sync is allowed and required.
2. User-turn ingestion is forbidden.
3. `last_user_message_at` must not move.
4. `turn_count` must not move just because the character initiated.
5. `last_character_message_at` advances only after successful delivery commit.
6. Await contracts activate only after successful delivery commit.

### Failure safety rules

Follow the existing proactive failure-policy semantics:

- recover if the allowed recovery path succeeds
- otherwise drop and audit

Spec consequences that must remain true:

- no fake degraded proactive reply
- no ghost await contract
- no false `last_character_message_at`
- no staged tool or send artifacts left behind

## 7. Test Coverage Requirements

The proactive limited rollout needs coverage at four levels.

### 7.1 Entry-guard unit tests

Add or update tests for:

- proactive trigger admitted in `limited` mode when all proactive preconditions pass
- proactive trigger still rejected in `full` mode rollout configurations
- reject when authorization metadata is missing
- reject when domain/consent policy blocks proactive contact
- reject when an active user-target await contract would stack pressure

### 7.2 Planner unit tests

Add or update tests for:

- `proactive_authorized` resolves to `low_pressure_checkin` by default
- pending `retelling_hook` still wins and produces `retelling_update`
- proactive path never resolves to the other reactive-only limited acts
- proactive normalization never emits `burst_candidate`
- proactive await-contract urgency stays low

### 7.3 Proactive limited entry orchestration tests

Add focused tests for the new proactive runner:

- Time Sync runs
- user-turn ingestion does not run
- `last_user_message_at` is unchanged
- `turn_count` is unchanged
- pending retelling hooks are loaded and optionally consumed only on successful delivery
- no send-side state is committed on failure

### 7.4 S2 and enforcement tests

Add tests for:

- live S2 success path for `low_pressure_checkin`
- live S2 success path for `retelling_update`
- validation failure causes silent drop, not safe fallback
- semantic-risk failure causes silent drop, not safe fallback
- content-frame mismatch causes silent drop, not safe fallback
- delivery commit failure rolls back await-contract and `last_character_message_at`

### 7.5 Regression coverage

Extend the golden/regression layer around `BR-003` and add proactive-specific cases for:

1. safe proactive growth with high inhibition
2. proactive retelling delivery from a pending hook
3. proactive blocked by active await contract
4. proactive blocked by quiet hours without override
5. proactive drop after S2 validation failure
6. repeated non-response reducing proactive eligibility over time

## Recommended Module Seams

Likely future implementation seams:

- `src/behavior/entry-guard.ts`
- `src/server/behavior-kernel-limited-entry.ts`
- `src/behavior/planner/index.ts`
- `src/server/behavior-kernel-limited-s2-execution.ts`
- `src/server/behavior-kernel-limited-reply.ts`
- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

The main architectural recommendation is to keep the proactive path explicit rather than hiding it behind the existing `user_message` branch.

## Summary

`proactive_authorized` should be added as a limited-only trigger with stricter admission and stricter failure semantics than `user_message`.

For this slice:

- proactive is post-evaluator, not a scheduler tick
- valid acts are only `low_pressure_checkin` and hook-driven `retelling_update`
- no user-turn ingestion
- same planner-first S2 stack
- no safe-template fallback
- drop and audit on failure

That keeps the rollout aligned with the spec and with the current limited-enforcement strategy: small surface, clear audit, verifiable behavior.

# S2 Execution Integration Design

Date: 2026-03-11

## Goal

Replace template-only limited replies with real S2-generated text while keeping the planner contract, validator discipline, and safe fallback path that already exist in the limited user-message flow.

This design is intentionally scoped to `soulvai2` mainline behavior-kernel limited execution. It does not reopen `/api/v1`, legacy `/soulvai/*`, or broad fallback cleanup.

## Current Baseline

Today the limited path works like this:

1. `runBehaviorKernelLimitedEntry()` computes a `ReplyBehaviorPlan`
2. the normal coordinator pipeline already produces legacy S2 text
3. `enforceLimitedReply()` validates that text against the plan
4. if validation fails, the limited path drops to a safe template fallback

This already gives:

- planner coverage for all 11 V1 acts
- explainability fields on the limited path
- structural S2 validation via `src/behavior/s2-execution/validator.ts`
- semantic/risk/content-frame fallback enforcement in `src/server/behavior-kernel-limited-reply.ts`

What is missing is a planner-first S2 execution path for limited mode. The limited path still consumes legacy reply text instead of generating from the planner blueprint directly.

## Approaches Considered

### A. Reuse the full coordinator S2 path unchanged

Pros:

- smallest code delta
- keeps existing card/preset/history prompt stack

Cons:

- planner is still not the primary execution contract
- full `prompt-assembler.ts` includes card- and preset-level behavior shaping that can conflict with limited-path act control
- does not actually solve the “blueprint to S2” gap

Reject for first cut.

### B. Dedicated limited S2 executor reusing existing S2 primitives

Pros:

- planner remains the only behavioral authority
- reuses current S2 client, queue, prompt contract, and validator
- easiest path to act-by-act rollout

Cons:

- introduces a second S2 prompt assembly surface
- card-style richness remains intentionally reduced in phase 1

Recommended.

### C. Immediate hybrid with full prompt assembler plus planner constraints

Pros:

- potentially richer language from day one

Cons:

- too many competing prompt authorities
- harder to debug why an act drifted
- larger regression surface than this phase needs

Defer.

## Recommended Architecture

Add a dedicated limited-mode S2 execution layer that sits between the planner and the existing limited reply enforcement.

Target flow:

1. limited entry computes `ReplyBehaviorPlan`
2. limited S2 executor decides whether this act is enabled for live S2 generation
3. if enabled, it builds a planner-first S2 prompt and calls the existing S2 client
4. generated text is validated structurally and semantically
5. if valid, deliver it
6. if S2 fails or output is invalid, fall back to the existing safe template renderer

The limited path should remain planner-first. `prompt-assembler.ts` must not become a parallel behavior authority in this mode.

## Planner Blueprint -> S2 Constraint Translation

`ReplyBehaviorPlan` is already close to the Section 9 S2 contract. The executor should translate it in two layers: structured blueprint payload plus natural-language constraint reinforcement.

### Direct structured inputs

Pass these plan blocks through essentially unchanged:

- `action_decision`
- `speech_act_blueprint`
- `content_strategy`
- `interaction_constraints`
- `tool_orchestration_blueprint`
- `outing_offer_blueprint`
- `await_contract_blueprint`
- `media_payload_blueprint` only as a negative constraint in phase 1

Also pass:

- compact `RuntimeState` identity / relationship / emotion snapshot
- a short `situation_summary`
- optional `tool_result_context` when tool-backed execution exists later

### Natural-language reinforcement rules

The prompt builder should expand the most failure-prone constraints into explicit rules:

- `question_count_max`
- `may_open_new_topic`
- `max_new_information_units`
- `max_submission_level`
- `max_accusation_level`
- `ending_shape`
- `reply_length`
- `delivery_style`

The existing `buildS2SystemPrompt()` already covers length, delivery style, and some hard constraints. First-cut work should extend it to include the missing Section 9 translations:

- explicit question rule
- explicit topic rule
- submission ceiling rule
- accusation ceiling rule
- ending-shape text for all four shapes
- explicit “do not emit media markup / tool narration / planner recap”

### First-cut translation guidance by act

For the first enabled acts:

- `low_pressure_checkin`
  - keep `max_new_information_units = 1`
  - allow at most one question
  - require low-pressure wording
  - preserve `open_loop` ending without turning it into demand

- `task_confirmation`
  - require one concrete confirmation move
  - no question
  - no new scheduling or process elaboration
  - `micro + single + soft_close` should stay extremely compressed

## Wiring Existing S2 Infrastructure Into Limited Path

### `src/behavior/s2-execution/prompt.ts`

This becomes the canonical planner-first limited S2 prompt builder.

Changes expected in a later implementation:

- keep `buildS2SystemPrompt()` as the base
- expand it to match Section 9.9 translation rules
- allow a minimal optional history/surface block without changing authority order

The fixed order from the spec should remain:

1. identity block
2. compact state grounding
3. situation
4. planner blueprint
5. hard constraints
6. delivery execution rule
7. final output contract

### `src/behavior/s2-execution/validator.ts`

This remains the first validation gate for generated text.

Role:

- structural validation only
- plain text / no wrappers
- question count
- split count vs delivery style
- ending shape
- reply-length budget

It should stay independent from act semantics.

### `src/coordinator/prompt-assembler.ts`

Do not reuse `assemble()` wholesale for first-cut limited execution.

Reason:

- it is card/preset/history oriented
- it injects engagement and style guidance that can outrank or blur limited act constraints
- Section 9 requires a stable planner-first prompt skeleton

Recommended limited-path wiring:

- phase 1: do not call `assemble()` directly from limited mode
- if needed, extract or add a narrow helper for formatting a small recent-history message list
- later phase: add a behavior-specific wrapper that reuses safe assembler primitives without importing full card PHI / SOUL / preset behavior rules

In other words, limited S2 should reuse the S2 transport stack, not the full card-style authoring stack.

### `src/coordinator/s2-queue.ts` and `src/coordinator/system2/client.ts`

Reuse both directly.

- `S2Queue` keeps the same serial-call discipline
- `callSystem2()` remains the actual provider client
- model selection, timeout, and degrade behavior should stay aligned with existing S2 config

The limited executor should produce the same `{ system, messages }` shape expected by `callSystem2()`.

### Limited-path integration points

The new executor should be called from the same places that currently call `enforceLimitedReply()`:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

Recommended orchestration shape:

1. compute limited plan
2. if act is on the limited-live-S2 allowlist, run limited S2 generation
3. run limited enforcement on the generated text
4. if act is not on the allowlist, skip straight to existing template fallback behavior

This keeps rollout explicit and act-scoped.

## Minimal First Cut

The minimal cut should enable real S2 generation only for:

- `low_pressure_checkin`
- `task_confirmation`

Reason:

- both are low-tool, low-media, no-conflict acts
- both have narrow semantic budgets
- both already have simple fallback templates and content-frame checks
- they let us validate the execution contract without taking on conflict or repair acts first

### Phase-1 behavior

For allowlisted acts:

1. generate from planner-first limited S2 prompt
2. validate output
3. deliver valid output
4. fall back to existing template if invalid

For non-allowlisted acts:

- keep current template fallback path exactly as today

### What first cut should not do

- no full-card `assemble()` prompt
- no public-life or media generation expansion
- no tool orchestration expansion
- no automatic enablement for all 11 acts
- no retry loop that repeatedly asks S2 to self-correct

### Suggested execution surface

Add one small orchestrator module, conceptually:

- `runLimitedS2Execution(plan, state, eventContext, config) -> generated text | failure`

This module should own:

- prompt construction
- call through `S2Queue` + `callSystem2()`
- first-pass validation result capture

`enforceLimitedReply()` should remain the final gate and fallback owner.

## Content-Frame Validation For S2-Generated Text

The current `detectContentFrameMismatch()` is the right place in the stack conceptually, but it should evolve from a fallback-only heuristic into an explicit semantic validator for limited S2 output.

Recommended validation order:

1. `validateS2Output(plan, rawText)` for structural contract
2. semantic risk scan against `must_avoid` and hard risk classes
3. content-frame validation for act-level semantic fit
4. fallback if any layer fails

### Validator contract

Instead of a boolean-only check, the content-frame layer should eventually return structured reasons, for example:

- `MISSING_REQUIRED_MOVE`
- `DISALLOWED_QUESTION`
- `INTRODUCED_NEW_TOPIC`
- `WRONG_ACT_FRAME`
- `TOO_INTENSE_FOR_PLAN`

### First-cut act-specific expectations

`low_pressure_checkin` should:

- feel like a gentle reach-out
- not sound like repair, protest, or withdrawal
- avoid pressure phrases
- if it asks a question, that question must be the single relational move rather than an extra topic

`task_confirmation` should:

- clearly confirm the immediate next step
- not reopen discussion
- not ask follow-up questions
- not elaborate into a new plan

### Why this matters

Structural validation alone is insufficient. A syntactically valid reply can still drift acts, for example:

- a `task_confirmation` turning into a soft follow-up question
- a `low_pressure_checkin` sounding like reassurance-seeking pressure

The content-frame validator is the layer that keeps the planner’s semantic intent intact.

## Safety Nets

The limited path should keep template fallback as the terminal safety mechanism.

### Failure conditions that must fall back

- S2 call timeout or provider failure
- empty or malformed output
- structural validation failure
- semantic risk violation
- content-frame mismatch
- unsupported act for live limited S2

### Fallback behavior

Use the existing `renderSafeFallback()` path and preserve current guarantees:

- no new topic
- no question when forbidden
- reply-length discipline
- language-specific safe templates
- same action replacement semantics

### Retry policy

First cut should not add a second LLM retry layer beyond the existing provider retry in `callSystem2()`.

If the provider call returns bad text, fall back immediately. This keeps latency bounded and avoids hidden prompt loops.

### Observability

Extend limited-path debug fields so traces can explain what happened. Suggested fields:

- `limited_s2_attempted: boolean`
- `limited_s2_source: 'generated' | 'fallback_template'`
- `limited_s2_act_eligible: boolean`
- `limited_s2_validation_errors: string[]`

Existing `limited_reply_enforcement` can stay, but it should distinguish template fallback after live limited S2 from fallback due to non-enabled acts.

## Test Coverage Requirements

### Unit tests

Add or extend tests for:

- planner-to-prompt translation in `prompt.ts`
- question/topic/submission/accusation/ending rule rendering
- limited act allowlist behavior
- structural validator behavior on generated outputs
- content-frame validator for `low_pressure_checkin`
- content-frame validator for `task_confirmation`
- fallback on malformed or empty S2 output

### Integration tests

Add engine-level tests for limited mode where S2 is mocked.

Required cases:

1. `low_pressure_checkin` valid generated text passes through
2. `low_pressure_checkin` generated pressure text falls back
3. `low_pressure_checkin` generated extra-topic text falls back
4. `task_confirmation` valid generated text passes through
5. `task_confirmation` generated question falls back
6. unsupported act still uses template path
7. timeout/provider failure falls back cleanly
8. trace/debug records generated vs fallback outcome

Both current limited entrypoints should be covered:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

### Regression coverage

After first cut lands, add golden regression cases for:

- safe proactive low-pressure contact
- practical confirmation without topic expansion

These should assert structural and behavioral properties, not one exact final sentence.

## Rollout Plan

### Step 1

Introduce the limited live-S2 executor behind an act allowlist with:

- `low_pressure_checkin`
- `task_confirmation`

### Step 2

Stabilize validators and traces until generated-path fallback rates are acceptable.

### Step 3

Add the next act tier:

- `open_question`
- `closure`
- `reassurance_request`

### Step 4

Only after the contract is stable, consider selective reuse of richer prompt-assembler components for language quality.

## Non-Goals

- replacing the main coordinator pipeline architecture in this slice
- enabling all acts at once
- solving tool-backed or media-backed S2 execution now
- removing template fallback entirely
- letting prompt-assembler or card PHI outrank the planner in limited mode

## Recommendation

Implement a dedicated limited S2 executor that reuses the existing S2 transport and validation primitives, keeps `buildS2SystemPrompt()` as the planner-first authority surface, avoids wholesale reuse of `assemble()` in phase 1, and rolls out live generation only for `low_pressure_checkin` and `task_confirmation` first.

That gives the smallest credible path from “planner + fallback templates” to “planner + real constrained S2 execution” without losing the safety bar the limited path already has.

# Behavior Kernel Limited Validator Design

## Goal

Reduce `engine.ts` text-surgery in `limited` mode by moving enforcement toward the planner/S2 contract: validate the final reply against the `ReplyBehaviorPlan`, and only use a small safe fallback when the reply violates hard constraints.

## Why this slice

The current `limited` path already improves state continuity and reply cadence, but it still relies on mechanical punctuation replacement and sentence clipping in `engine.ts`. That matches the external review concern: the system is enforcing planner constraints too late and too crudely, which risks making the character feel mechanically trimmed instead of naturally constrained.

This slice keeps the current rollout discipline:
- still only applies to `user_message`
- still keeps `public-life`, tool, and media side effects off
- still avoids comparing against legacy/ST quality
- still optimizes for long-term companionship and continuity

## Recommended Approach

### Approach A: keep regex-based post-processing

Reject. It is cheap, but it deepens the exact failure mode called out in review: the limited path becomes a patch layer that rewrites user-visible text after the fact.

### Approach B: planner-validator passthrough + safe fallback

Recommended.

Flow:
1. `limited` mode still computes a `ReplyBehaviorPlan`
2. pipeline/legacy path still produces a reply for now
3. before final reply commit, validate that reply with `validateS2Output(plan, reply)`
4. if valid, keep the reply unchanged
5. if invalid, do not perform heavy punctuation surgery; instead, synthesize a small safe fallback reply from planner constraints and `content_strategy`

This moves the limited path closer to the real planner/S2 contract without forcing a full dedicated S2 execution path yet.

### Approach C: full limited-mode dedicated S2 generation

Not for this round. It is the long-term direction, but it is too large for the current slice.

## Design

### 1. Replace aggressive text surgery with validation-first enforcement

Current behavior:
- planner creates constraints
- engine mutates legacy reply using punctuation replacement and sentence truncation

New behavior:
- planner creates constraints
- engine validates legacy reply against the plan
- engine either:
  - accepts the reply unchanged, or
  - replaces it with a tiny safe fallback reply

This changes the semantics from "patch the text until it looks compliant" to "accept valid output, otherwise drop to a safe constrained output".

### 2. Add a tiny limited fallback renderer

The fallback renderer must stay intentionally boring and small.

Allowed inputs:
- `plan.content_strategy.core_message`
- `plan.content_strategy.emotional_tone`
- `plan.interaction_constraints.reply_length`
- `plan.interaction_constraints.ending_shape`
- `plan.speech_act_blueprint.delivery_style`

It must not:
- call an LLM
- invent new content beyond the planner message
- create `public-life` / tool / media side effects
- become a second planner

First version rules:
- `micro` / `short` / `medium` map to 1 / 1-2 / 2-3 sentences max
- `soft_close` ends with a soft statement period, not a question
- `hard_close` ends with a firmer closed statement
- `open_loop` may leave a gentle continuation cue without a question if question budget is 0
- split style may map to `[SPLIT]` only when explicitly allowed; otherwise use one contiguous text block

### 3. Add audit fields for limited execution outcome

Extend `kernel_entry` or a nearby debug field with one small execution outcome summary:
- `limited_reply_enforcement: 'validated_passthrough' | 'safe_fallback'`
- `limited_reply_validation_errors?: string[]`

This helps trace/debug show whether the user-visible reply was accepted as-is or replaced by fallback.

### 4. Keep await contract and state semantics unchanged

This slice should not reopen the `ghost await` problem.
- state ingestion still happens early
- await activation still commits only after successful delivery
- fallback path still uses the same delivery commit discipline

## Files expected to change

- `src/server/engine.ts`
- `src/behavior/s2-execution/validator.ts` (possibly only tests if current validator is sufficient)
- `src/server/__tests__/engine-behavior-runtime.test.ts`
- `src/__tests__/api-v1-routes.test.ts` (if audit surface changes)
- possibly a new small helper file, e.g. `src/server/behavior-kernel-limited-reply.ts`

## Testing strategy

### Required tests
1. a reply that already satisfies `limited` constraints passes through unchanged
2. a reply that violates question budget falls back to safe limited reply
3. a reply that violates ending shape falls back instead of punctuation surgery
4. a reply that violates information budget falls back instead of naive clipping
5. trace/debug exposes whether the final reply was passthrough or fallback
6. no change to `clawti` / `soulvai` route contracts

### Explicit non-goals for this slice
- no new UI
- no proactive path expansion
- no dedicated limited S2 live generation path
- no public-life side effects

## Success criteria

This slice succeeds if:
- `limited` mode is less dependent on mechanical reply rewriting
- planner constraints are enforced through a validator-first path
- invalid replies fail into a safe constrained fallback
- trace/debug can explain which path happened
- tests and typecheck stay green

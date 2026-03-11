Date: 2026-03-12

# S2 Dynamic Input Design

## Goal

Audit and harden the dynamic input contract for limited-path S2 execution so the S2 layer receives the structured behavioral context the spec expects, without redesigning the current planner-first S2 architecture.

This slice stays narrow:

1. limited-path only,
2. current planner-first prompt builder only,
3. no new S2 transport architecture,
4. no new multi-stage prompt system,
5. no expansion beyond the existing 11 V1 acts.

Recommended approach:

- keep `runLimitedS2Execution()` and `buildS2SystemPrompt()` as the current execution path,
- make the required dynamic inputs more explicit and complete,
- avoid relying on raw `JSON.stringify(plan)` as the only structured carrier for important constraints.

## 1. Spec Audit

## 1.1 What the spec says S2 must receive

Spec Section 9.5 requires these dynamic inputs for each turn:

1. `character_identity`
2. `relationship_snapshot`
3. `emotion_snapshot`
4. `situation_summary`
5. `action_decision`
6. `speech_act_blueprint`
7. `content_strategy`
8. `interaction_constraints`
9. `tool_orchestration_blueprint`
10. optional `tool_result_context`
11. `outing_offer_blueprint`
12. `await_contract_blueprint`

The spec also requires:

1. compact rendering,
2. planner blueprint presented after state snapshot and before hard constraints,
3. double reinforcement:
   - structured planner input,
   - natural-language hard constraints,
4. S2 must execute the planner contract rather than reinterpret it.

## 1.2 Additional implied input requirements

From Sections 8 and 9 together, S2 also effectively needs:

1. enough act-specific context to realize the selected speech act correctly,
2. content-frame expectations that keep the act emotionally and semantically aligned,
3. domain-policy-constrained behavior limits when those limits affect allowable execution,
4. stable normalization results rather than contradictory raw planner intent.

## 2. Current Limited S2 Input Surface

## 2.1 `runLimitedS2Execution()` today

Current input shape in `src/server/behavior-kernel-limited-s2-execution.ts`:

1. `state`
2. `plan`
3. `situation_summary`
4. optional `tool_result_context`
5. `system2Config`

This is already planner-first and structurally sound as a minimal execution surface.

## 2.2 `buildS2SystemPrompt()` today

Current prompt builder in `src/behavior/s2-execution/prompt.ts` includes:

1. fixed identity block telling S2 it is not the planner,
2. `character_id` only for identity,
3. full `relationship_profile` JSON snapshot,
4. full `current_emotion_state` JSON snapshot,
5. `situation_summary`,
6. `Planner Blueprint:` followed by `JSON.stringify(plan, null, 2)`,
7. optional freeform `tool_result_context`,
8. natural-language hard constraints translated from:
   - question rules
   - topic rules
   - submission ceiling
   - accusation ceiling
   - ending shape
   - length rule
   - delivery style
9. final output contract.

## 2.3 Validation today

Current validation in `src/behavior/s2-execution/validator.ts` covers:

1. malformed wrapper output,
2. question budget,
3. split style,
4. ending shape,
5. information budget.

Additional semantic/content-frame enforcement happens later in:

- `src/server/behavior-kernel-limited-reply.ts`

That means some important contract enforcement is currently post-generation rather than explicit in the input contract.

## 3. What Is Strong Today

## 3.1 Planner-first structure already exists

The limited S2 path is not raw freeform prompting anymore.

It already receives:

1. runtime state,
2. full planner output,
3. explicit hard-constraint translation,
4. optional tool-result context,
5. act allowlist.

That means this gap is no longer “S2 has no structure.” The gap is completeness and precision of that structure.

## 3.2 All 11 current V1 acts are technically represented

Because the full `ReplyBehaviorPlan` is injected structurally, all 11 implemented acts are present to S2 at the data level.

The act types are:

1. `low_pressure_checkin`
2. `emotional_bid`
3. `task_confirmation`
4. `open_question`
5. `reassurance_request`
6. `closure`
7. `repair_acknowledgement`
8. `withdrawal_marker`
9. `retelling_update`
10. `repair_bid`
11. `protest_bid`

So the gap is not “missing act ids.” It is whether the prompt gives enough explicit act-specific behavioral context beyond raw JSON.

## 4. Gaps Relative To Spec

## 4.1 Character identity is thinner than the spec implies

Current identity block exposes only:

- `character_id`

The spec expects `character_identity`, not just an opaque id.

In limited V1, this does not need a full persona payload, but it should at least include compact identity/behavior grounding fields rather than only the id token.

## 4.2 Planner blueprint is present but weakly structured in the prompt text

Current prompt simply dumps `JSON.stringify(plan)`.

That technically contains the required blocks, but it is weak in two ways:

1. important fields are not surfaced as individually emphasized dynamic inputs,
2. there is no compact, act-aware rendering that highlights the most behaviorally decisive parts for S2.

This matters because the spec explicitly calls for structured blueprint input plus double reinforcement, not only one raw serialized object.

## 4.3 Domain-policy constraints are not surfaced directly to S2

Current limited S2 input does not receive domain-policy summary or execution constraints directly.

Today domain policy influences planning upstream, but S2 does not explicitly see:

1. domain profile,
2. domain constraint summary,
3. that certain emotional/intimacy/outing/await semantics were already constrained by policy.

This is acceptable only if planner normalization fully captures those constraints. Right now that is only partly true.

## 4.4 Content-frame contract is enforced mainly after generation

Current content-frame checking is downstream in `behavior-kernel-limited-reply.ts`.

That means S2 is asked to generate without a strong explicit input-level description of:

1. what content frame the act belongs to,
2. what frame drift is prohibited,
3. how the target tone and frame differ across the 11 acts.

The prompt includes `content_strategy.emotional_tone`, but that is weaker than a clear frame contract.

## 4.5 Situation context is too thin for some acts

Current `situation_summary` is usually one line such as:

- latest user message
- authorized proactive send reason

This is often enough for simple acts, but weaker for:

1. `repair_acknowledgement`
2. `repair_bid`
3. `protest_bid`
4. `retelling_update`
5. `withdrawal_marker`

Those acts benefit from compact interpretive context such as:

1. interaction read,
2. primary meaning,
3. significant signal deltas,
4. limited decision basis summary.

Currently that information exists elsewhere in runtime but is not explicitly passed into S2.

## 4.6 Outing and optional blocks are structurally present but not semantically foregrounded

`outing_offer_blueprint` is included inside plan JSON, but it is not separately surfaced in the prompt.

For a parallel optional block, this is weaker than the spec suggests:

1. S2 should understand that the outing block is parallel, not merged into `await_contract`,
2. if outing is disabled, that absence should still be part of the execution context,
3. if enabled later, the prompt needs a clearer representation of its role.

## 4.7 Tool result context is too weakly structured

`tool_result_context` is currently a plain optional string.

The spec says tool result should be structured internal context, not a simulated user message.

For limited V1, a string may remain acceptable, but the prompt should label it more explicitly as internal tool context with stronger separation from user-authored content.

## 5. Answering The Requested Audit Questions

## 5.1 Are all 11 act types properly represented in S2 prompt assembly?

Partially yes.

They are represented structurally through `plan`, but weakly at the prompt-contract level because:

1. S2 sees the act id inside raw planner JSON,
2. but act-specific semantic framing is not consistently reinforced in a compact readable slot,
3. frame-specific prohibitions are mostly post-generation rather than input-level.

Conclusion:

- all 11 are present,
- representation is technically complete but behaviorally under-explained.

## 5.2 Does the S2 input include enough behavioral context for the act?

Partially.

Strong enough for:

1. `low_pressure_checkin`
2. `task_confirmation`
3. `open_question`
4. `closure`
5. `reassurance_request`

Weaker for:

1. `repair_acknowledgement`
2. `repair_bid`
3. `protest_bid`
4. `withdrawal_marker`
5. `retelling_update`
6. `emotional_bid`

Those need more compact interpretive context than the current `situation_summary` plus raw JSON dump.

## 5.3 Are domain-policy constraints surfaced to S2?

No, not explicitly.

They are only indirectly present through already-normalized planner output.

That is a gap because the spec expects policy-constrained execution, and some of those constraints should be visible at S2 input level as execution boundaries.

## 5.4 Is the content-frame contract enforced at the input level?

Only weakly.

Current input-level support:

1. `content_strategy`
2. hard constraints for budget/style/question/topic

Missing:

1. explicit content-frame declaration,
2. explicit frame drift prohibition by act class,
3. compact mapping from act type to expected frame/tone.

Most frame control is still effectively validated after generation.

## 6. Recommended Minimal Changes

## 6.1 Keep the current executor signature, but enrich the prompt inputs

Do not redesign `runLimitedS2Execution()`.

Instead:

1. keep `state`, `plan`, `situation_summary`, and optional tool context,
2. add one compact derived input object for S2 prompt assembly, or
3. derive the missing compact summaries inside `buildS2SystemPrompt()`.

This is enough for V1.

## 6.2 Add compact explicit prompt slots for the required dynamic inputs

Recommended prompt changes:

1. `Character Identity`
   - more than just `character_id`; include compact domain and current role context.
2. `Relationship Snapshot`
   - keep compact JSON or compact key/value rendering.
3. `Emotion Snapshot`
   - same.
4. `Interpretation Context`
   - add compact:
     - interaction read
     - primary meaning
     - significance
     - key signal tuple
5. `Planner Blueprint`
   - keep raw plan JSON if desired,
   - but also add a compact highlighted block for:
     - `speech_act_blueprint`
     - `content_strategy`
     - `interaction_constraints`
     - `await_contract_blueprint`
     - `outing_offer_blueprint`
6. `Domain Constraint Summary`
   - compact summary of relevant execution boundaries.
7. `Tool Result Context`
   - explicitly labeled as internal structured context when present.

This is a prompt completeness change, not a transport change.

## 6.3 Add explicit content-frame input reinforcement

Minimal addition:

- include a compact “Target Content Frame” slot derived from planner output:
  - act type
  - emotional tone
  - whether the reply is repair / low-pressure / retelling / reassurance / withdrawal / protest / task / question / closure.

And add one natural-language rule:

- do not drift into a different act frame than the target content frame.

This makes the later content-frame validator less compensatory.

## 6.4 Surface domain-policy constraints as execution hints, not full policy objects

Do not pass the whole domain-policy object.

Pass only a compact S2-relevant summary, for example:

1. `domain_profile`
2. whether outing block is allowed
3. whether await pressure is capped
4. whether proactive intimacy is blocked

This keeps the prompt compact and aligned with execution needs.

## 6.5 Keep tool/media/outing optional blocks visible even when inactive

The prompt should explicitly show optional block status, not only include them implicitly inside raw plan JSON.

Why:

1. S2 should know those blocks exist but are separate,
2. inactive optional blocks still matter as execution boundaries,
3. this reduces accidental semantic leakage between reply text and optional execution surfaces.

## 7. Minimal File-Level Changes Likely Needed Later

If implemented after approval, the likely files are:

- `src/behavior/s2-execution/prompt.ts`
  - main completeness work
- `src/server/behavior-kernel-limited-s2-execution.ts`
  - optional compact input shaping if needed
- `src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts`
  - executor input/result expectations
- `src/behavior/s2-execution/__tests__/prompt.test.ts`
  - prompt slot coverage
- possibly `src/server/__tests__/engine-behavior-runtime.test.ts`
  - one or two integration assertions for improved frame/domain context

## 8. Out Of Scope

This design does not attempt to:

1. replace the current limited S2 executor,
2. build a new multi-part prompt schema transport,
3. introduce full replay or prompt override APIs,
4. redesign post-generation validators,
5. add new execution capabilities for tool/media/outing beyond current limited V1 scope.

## 9. Decision Summary

The current limited S2 path already has planner-first structure, but the dynamic input contract is still thinner than the spec expects.

The main gaps are:

1. domain-policy constraints are only implicit,
2. act-specific interpretive context is under-surfaced,
3. content-frame expectations are mostly enforced after generation,
4. optional blocks are present in plan JSON but not foregrounded as execution context.

The minimum viable fix is to enrich `buildS2SystemPrompt()` with compact explicit slots for:

1. identity/domain context,
2. interpretation context,
3. highlighted planner sub-blocks,
4. domain constraint summary,
5. target content frame,
6. explicitly labeled optional execution blocks.

That closes the S2 dynamic input gap without changing the current limited S2 architecture.

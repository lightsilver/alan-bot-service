Date: 2026-03-12

# Planner Optional Blocks Design

## Goal

Audit and harden the planner’s optional execution blocks for the limited-path V1 slice without expanding execution capabilities beyond what already exists in the repo.

This design covers only:

1. `outing_offer_blueprint`
2. `retelling_hook_consumed`
3. `cognitive_modifier_proposals`
4. `turn_goals`

Recommended approach:

- keep the planner as the sole producer of optional behavioral blueprints,
- tighten the blocks that already exist,
- explicitly document what remains shape-only vs execution-backed,
- avoid adding new execution systems in this slice.

## 1. Spec Audit

## 1.1 `outing_offer_blueprint`

Spec Section 8.10 requires:

1. a parallel optional block, not a replacement for ordinary reply planning,
2. structured outing/public-dispatch proposal data,
3. separation from `await_contract`,
4. materialization into an outing/public-life object through a later lifecycle,
5. coexistence with normal reply execution.

Implication for limited V1:

- planner should emit a meaningful outing block when domain policy and current turn conditions warrant it,
- but the block itself remains a proposal until later orchestration materializes it.

## 1.2 `retelling_hook_consumed`

The retelling flow sections and current limited-path public-life design imply:

1. planner may consume a pending retelling hook when the selected act actually uses it,
2. the signal must be explicit so later orchestration can mark the hook consumed,
3. failed delivery/drop paths must not falsely commit consumption.

Implication:

- `retelling_hook_consumed` is planner output,
- but lifecycle commitment belongs to downstream execution and failure policy.

## 1.3 `cognitive_modifier_proposals`

Spec Section 4.9 defines `cognitive_modifiers` as time-compatible temporary modifiers managed by Time Sync and Event Processor. The broader planner/event boundary rules imply:

1. planner may suggest behavior-local temporary modifiers,
2. planner must not directly mutate runtime state,
3. downstream approved managers would later materialize any accepted proposals.

Implication for V1:

- if added now, this should be output-shape-only unless there is already an approved downstream materializer.

## 1.4 `turn_goals`

Spec Section 4.7 requires:

1. `turn_goals` are ephemeral,
2. they may be rewritten frequently by current context,
3. they may influence planner behavior,
4. they remain distinct from personality and relationship state.

Implication:

- the planner must at least consume `turn_goals`,
- longer term, turn-level goals may also need a clearer planner-driven update path,
- but the planner should not directly persist goal state by itself.

## 2. Current Code Audit

## 2.1 `outing_offer_blueprint` today

What exists:

1. `ReplyBehaviorPlan` already includes `outing_offer_blueprint`.
2. Every current builder emits the field.
3. `maybeBuildOutingOfferBlueprint()` in `src/behavior/planner/index.ts` can enable the block.
4. Downstream materialization exists in:
   - `src/public-life/materialize-offer.ts`
   - `src/public-life/orchestration.ts`
   - `src/server/behavior-public-life-bridge.ts`

Current planner gating:

1. domain policy must allow outing offers,
2. state domain must be `creator_adult`,
3. `state.goal_stack.turn_goals` must contain `propose_public_dispatch`,
4. `safety_score >= 70`,
5. `rupture_load <= 20`.

What is missing:

1. the block is not meaningfully conditioned on the current interpreted turn,
2. it is effectively a state/domain gate, not a turn-specific planner decision,
3. candidate hub / intent data is currently hardcoded to one dispatch shape,
4. the planner’s output does not explain why outing was enabled or disabled.

Audit conclusion:

- shape exists,
- downstream materialization exists,
- but planner logic is thinner than the spec’s “when turn conditions warrant it” requirement.

## 2.2 `retelling_hook_consumed` today

What exists:

1. `ReplyBehaviorPlan` includes `retelling_hook_consumed: boolean`.
2. `buildRetellingPlan()` sets it to `true`.
3. all other act builders set it to `false`.
4. planner integration already accepts a pending `retelling_hook`.
5. `applyRetellingHookAdjustments()` only changes retelling plans when a hook exists.
6. downstream hook-consumption flows exist:
   - `src/public-life/planner-retelling-flow.ts`
   - `src/public-life/retelling-consumption.ts`
   - `src/server/behavior-kernel-limited-retelling-hook-flow.ts`

Current behavior:

1. if a pending hook is present, the rule layer strongly prefers `retelling_update`,
2. the planner marks `retelling_hook_consumed = true`,
3. downstream code delays actual consumption until the appropriate outcome path.

What is missing or weak:

1. there is no stronger invariant tying `retelling_hook_consumed` to “a hook actually existed and the plan actually used it,”
2. the signal is binary only; no reason/category is recorded,
3. there is no explicit audit field showing planned consumption vs committed consumption.

Audit conclusion:

- this block is the most complete of the four,
- the remaining gap is mostly invariant/audit strength, not missing infrastructure.

## 2.3 `cognitive_modifier_proposals` today

What exists:

1. runtime state has `cognitive_modifiers`,
2. Time Sync and Event Processor mutate real modifiers,
3. planner has no `cognitive_modifier_proposals` field,
4. there is no downstream materializer for planner-suggested modifiers.

Audit conclusion:

- spec-adjacent concept exists at the state layer,
- planner proposal surface does not exist,
- execution support for planner-driven proposals does not exist.

This is a true gap, not a partially wired one.

## 2.4 `turn_goals` today

What exists:

1. runtime state includes `goal_stack.turn_goals`,
2. bootstrap/store supports it,
3. planner reads state goals only indirectly today:
   - the only explicit planner use in the optional-block area is `propose_public_dispatch`,
4. there is no planner output block for updated turn goals,
5. there is no downstream manager in the limited path that refreshes/persists turn goals from planner output.

Audit conclusion:

- `turn_goals` exist as input state,
- the planner does not currently update them,
- optional-block support here is minimal and effectively state-read-only.

## 3. Gap Analysis By Block

## 3.1 `outing_offer_blueprint`

Gap:

- the planner can emit it, but current enablement is mostly a static domain/goal gate.

Spec mismatch:

- the spec expects turn-conditioned proposal semantics,
- current code does not incorporate interpretation-level signals into outing enablement.

Minimum change to close the gap:

1. keep the existing block shape,
2. keep the current downstream materialization,
3. tighten `maybeBuildOutingOfferBlueprint()` so it also requires a turn-conditioned signal from current state/interpretation, not only domain + goal flags.

For limited V1, the most pragmatic trigger is:

- require a specific `turn_goal` such as `propose_public_dispatch`,
- and require a low-pressure turn profile:
  - non-proactive only if explicitly intended, or proactive only if domain permits,
  - low boundary pressure,
  - non-fragile relationship conditions,
  - stable momentum/safety.

No new execution capability is required. This is planner selection hardening only.

## 3.2 `retelling_hook_consumed`

Gap:

- planner signal exists, but its semantics are only conventionally tied to a pending hook and successful downstream outcome.

Minimum change to close the gap:

1. keep the existing boolean,
2. make planner semantics stricter:
   - only `true` when a real unconsumed hook is present and the selected act is `retelling_update`,
3. add targeted tests proving:
   - no pending hook => never consumed,
   - non-retelling acts => never consumed,
   - pending hook + retelling plan => consumed proposal `true`,
   - proactive drop / failed delivery does not commit actual consumption.

This is mostly regression and invariant hardening.

## 3.3 `cognitive_modifier_proposals`

Gap:

- field missing entirely.

Spec mismatch:

- planner currently has no way to propose temporary modifiers even as ephemeral output.

Minimum viable V1 change:

1. add a `cognitive_modifier_proposals` field to `ReplyBehaviorPlan`,
2. default it to `[]` in all existing builders,
3. do not materialize it into runtime state yet,
4. optionally emit proposals only in the narrowest already-meaningful cases later, but the minimal parity cut is shape-first with no new execution.

Why this is the right scope:

- it closes the planner-output parity gap without inventing a new modifier execution subsystem,
- it stays within the user’s constraint of no new execution capabilities.

## 3.4 `turn_goals`

Gap:

- planner reads them indirectly, but there is no explicit planner-managed update path.

Spec mismatch:

- `turn_goals` are supposed to be ephemeral and current-context-shaped,
- current limited path mostly relies on preexisting goal state.

Minimum viable V1 change:

1. do not add planner-side persistence of goals in this slice,
2. explicitly document that planner currently consumes turn goals but does not rewrite them,
3. if a planner output extension is needed, prefer an ephemeral `turn_goal_updates` or `resolved_turn_goals` field later rather than mutating runtime state directly now.

For this slice, the minimum closure is likely documentation plus tests for the current read-path, not a new write path.

## 4. Recommended V1 Design

## 4.1 `outing_offer_blueprint`

Recommended change:

1. keep the current field shape,
2. keep execution/materialization unchanged,
3. refine planner enablement to require:
   - domain policy allows outing,
   - domain is compatible,
   - `turn_goals` explicitly request public dispatch,
   - relationship safety/momentum gates pass,
   - current interpretation is low-pressure enough to support a parallel outing proposal.

This turns the block into a genuine planner optional block instead of a mostly static domain toggle.

## 4.2 `retelling_hook_consumed`

Recommended change:

1. keep the boolean field,
2. add explicit invariants/tests tying it to:
   - presence of a pending hook,
   - `retelling_update` act selection,
   - downstream consumption only after successful allowed outcome.

No shape change is required unless later audit wants richer reason metadata.

## 4.3 `cognitive_modifier_proposals`

Recommended change:

1. add the field to `ReplyBehaviorPlan` as an array of proposal objects,
2. default to empty array across all builders,
3. no runtime application yet.

Suggested minimal shape:

```ts
{
  tag: string;
  intensity: number;
  ttl_hours: number;
  rationale: string;
}
```

This stays planner-output-only in V1.

## 4.4 `turn_goals`

Recommended change:

1. keep current state-read behavior,
2. do not add planner-persisted goal mutation in this slice,
3. add tests/documentation proving how existing `turn_goals` influence optional blocks, especially outing enablement.

This is enough for limited V1 because execution should not be widened here.

## 5. Minimal File-Level Changes Likely Needed Later

If implemented after approval, the likely files are:

- `src/behavior/planner/index.ts`
  - add `cognitive_modifier_proposals`
  - tighten `outing_offer_blueprint`
  - strengthen `retelling_hook_consumed` invariants
- `src/behavior/planner/__tests__/planner.test.ts`
  - optional-block unit coverage
- `src/server/__tests__/engine-behavior-runtime.test.ts`
  - integration expectations where optional blocks surface
- existing public-life tests
  - to prove outing/retelling flows stay correct

## 6. Out Of Scope

This design does not attempt to:

1. add new outing/public-life execution capabilities,
2. create a new planner-to-state modifier application path,
3. let the planner directly persist `turn_goals`,
4. redesign the goal system,
5. broaden tool/media execution beyond current limited-path scope.

## 7. Decision Summary

For limited-path V1:

1. `outing_offer_blueprint` should be hardened as a real planner-conditioned optional block, not just a domain gate.
2. `retelling_hook_consumed` already exists and mainly needs invariant/test hardening.
3. `cognitive_modifier_proposals` should be added as planner-output shape only, with no new execution path yet.
4. `turn_goals` should remain planner inputs in this slice; no new planner persistence path is needed yet.

That closes the optional-block gap narrowly without adding execution systems that the repo does not already support.

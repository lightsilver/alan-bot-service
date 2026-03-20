Date: 2026-03-12

# Final F1 Batch Design

## Goal

Close the last three F1-feasible gaps without leaving the limited-path boundary:

1. Section `8.x` cognitive modifier proposals
2. Section `14.11` soft retelling deepening
3. Sections `10.7` / `10.8` acceptance philosophy and automation guidance

This phase should:

1. deepen existing contracts,
2. improve explainability and regression confidence,
3. avoid creating new platforms or broad non-limited execution systems.

Out of scope:

1. a full cognitive-modifier execution platform,
2. a full public-life retelling engine beyond the current hook-based limited path,
3. a new dedicated regression orchestration framework.

## 1. Current Implementation Audit

## 1.1 Cognitive Modifier Proposals

Current state:

1. `ReplyBehaviorPlan` already includes `cognitive_modifier_proposals`
2. all current planners emit `[]`
3. `RuntimeState.cognitive_modifiers` already exists and is time-sync compatible
4. there is no downstream materializer or validator for planner proposals

What is missing:

1. no approved normalization/validation path
2. no audit surface for whether proposals were present, accepted, or ignored
3. no limited-path materialization contract, even a shape-only one

Gap relative to spec:

1. planner output shape exists
2. downstream handling is still effectively absent

## 1.2 Soft Retelling

Current state:

1. pending `retelling_hook` loading and consumption are real
2. limited-path `retelling_update` behavior is real
3. retelling decision basis already carries strong explainability:
   - `retelling_source_type`
   - `retelling_pressure`
   - bright/quiet/social/user-return buffers
4. content-frame and regression coverage for the current retelling slice are strong

What remains partial:

1. the broader “facts stable, emotional rendering relationship-shaped” contract is still implied more than explicitly encoded
2. there is no dedicated retelling summary object that separates:
   - hard episode anchors
   - soft retelling tone layer
3. S2 prompt sees retelling only through the generic plan + interpretation path, not a dedicated retelling context block

Gap relative to spec `14.11`:

1. current retelling behavior is good, but the contract is still distributed across multiple fields rather than foregrounded as one retelling surface

## 1.3 Acceptance Philosophy + Automation Guidance

Current state:

1. regression matrix is materially stronger than before
2. golden cases and content-frame matrix already assert:
   - structural output behavior
   - planner rule behavior
   - time-sync / S1 / planner layer expectations for parts of the matrix
3. debug/stage routes now exist for isolated S1 / planner / S2 runs
4. simple synthetic-time control exists via explicit `now` inputs in lower layers

What remains partial:

1. `10.7` acceptance philosophy is not encoded as shared reusable assertion helpers
2. `10.8` automation guidance is still spread across tests and conventions
3. synthetic time advancement remains one-step rather than a small reusable harness
4. per-layer assertions are present, but not packaged into a standard reusable regression helper surface

Gap relative to spec:

1. philosophy is implemented informally, not codified
2. automation support exists in pieces, not as a named testing contract

## 2. Recommended Approach

Recommended approach:

1. add a shape-only cognitive modifier proposal materializer that validates and normalizes proposals but does not mutate stable personality
2. add a compact dedicated retelling context summary for limited-path use in audit/prompt/regression
3. add reusable regression assertion and synthetic-time helpers instead of inventing a new runner

Why:

1. all three items are contract-deepening, not platform-building
2. the limited path already has good seams for all of them
3. this closes F1 honestly without pretending F2 systems already exist

Rejected approach:

1. directly materialize planner cognitive proposals into live runtime state on every turn
   - reject because there is no approved downstream contract yet, and it would silently change live affective behavior
2. build a new public retelling subsystem
   - reject because hook-based limited retelling already exists and only needs contract deepening
3. build a standalone regression orchestration package
   - reject because current suites only need helper-layer consolidation

## 3. Cognitive Modifier Proposal Design

## 3.1 Minimal F1 behavior

Add a shape-only materializer/validator, for example:

`src/behavior/state/cognitive-modifier-proposals.ts`

Purpose:

1. validate planner proposals,
2. normalize them into a safe staged form,
3. expose whether they would be applicable later,
4. do not yet write them into live `state.cognitive_modifiers`.

Suggested normalized shape:

```ts
type NormalizedCognitiveModifierProposal = {
  tag: string;
  intensity: number;
  ttl_hours: number;
  rationale: string;
  accepted: boolean;
  rejection_reason?: 'invalid_tag' | 'invalid_intensity' | 'invalid_ttl' | 'duplicate_tag';
}
```

Validation rules:

1. `tag` must be non-empty, trimmed, and small
2. `intensity` must clamp to `0..100`
3. `ttl_hours` must clamp to a reasonable range, for example `0.25..72`
4. duplicate tags collapse to one normalized entry
5. invalid items are retained only in audit/debug form, not passed forward as accepted staged proposals

Important boundary:

1. no mutation of `personality_profile`
2. no automatic write into `runtimeState.cognitive_modifiers`
3. phase 1 output is staged/observable only

## 3.2 Audit and prompt usage

Add a compact summary block to kernel audit, for example:

`cognitive_modifier_audit`

Fields:

1. `proposed_count`
2. `accepted_count`
3. accepted tags
4. rejected tags/reasons

S2 prompt can optionally include a small labeled block when accepted staged proposals exist, but should not imply they were already persisted.

## 4. Soft Retelling Deepening Design

## 4.1 Minimal F1 behavior

Keep the current `retelling_hook` and `retelling_update` machinery.

Add one compact derived retelling context summary, for example:

`src/server/behavior-kernel-retelling-context.ts`

Suggested summary fields:

1. `anchor_kind`
   - `ambient_return`
   - `social_echo_return`
   - `primary_encounter_return`
2. `anchor_summary`
   - compact tellable hook summary
3. `retelling_pressure`
4. `relationship_rendering`
   - `quiet`
   - `warm_return`
   - `soft_personal_return`
   - `bright_return`
   - `measured_after_cooling`
5. `fact_stability_rule`
   - fixed string stating that hard anchors must not be contradicted

Purpose:

1. make Section `14.11` explicit in one place
2. keep hard event anchor and soft emotional rendering separate
3. provide a reusable summary for:
   - kernel audit
   - S2 prompt
   - regression assertions

## 4.2 S2 and audit integration

Prompt:

1. when act is `retelling_update`, add a labeled `Retelling Context` block
2. explicitly state:
   - preserve hard episode anchor
   - vary emotional rendering by relationship context
   - do not contradict published facts

Audit:

1. add a compact `retelling_audit` block to `kernel_entry`
2. reuse existing decision-basis truth rather than inventing new runtime logic

This is not new behavior generation logic. It is contract surfacing.

## 4.3 Regression use

Extend current retelling assertions so they check not only the chosen tone family, but also:

1. hard-anchor stability metadata present
2. expected retelling rendering label present
3. no contradiction between retelling context and chosen content frame

## 5. Acceptance Philosophy + Automation Guidance Design

## 5.1 Encode the philosophy as helpers

Add reusable regression helpers, for example in:

`src/behavior/regression/assertions.ts`

Helper families:

1. `assertDirectionalStateChange()`
2. `assertPlannerConstraintIntegrity()`
3. `assertStructuralOutputContract()`
4. `assertAvoidedAntiPatterns()`

These correspond directly to spec `10.7`:

1. direction of state change
2. bounded semantic interpretation
3. planner constraint integrity
4. structural properties of final text
5. avoidance of known anti-patterns

## 5.2 Add lightweight automation helpers

Add small reusable helpers for `10.8`, not a new framework:

1. synthetic time helper
   - wraps repeated `now` advancement over the same base state
2. per-layer assertion helper bundle
   - standardizes time-sync / S1 / planner / final output checks
3. fixture expectation shape helper
   - reduces per-case duplication in golden tests

Suggested locations:

1. `src/behavior/regression/time-harness.ts`
2. `src/behavior/regression/assertions.ts`

## 5.3 Scope of automation in this phase

Do:

1. package what current tests already do manually
2. make multi-layer assertions easier to reuse
3. make synthetic time advancement less ad hoc

Do not:

1. build a scenario DSL
2. add model-backed test orchestration layers
3. replace existing golden-case files

## 6. Files Likely To Change

Cognitive modifier proposals:

1. [planner/index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/index.ts)
2. new `src/behavior/state/cognitive-modifier-proposals.ts`
3. [behavior-kernel-audit-helpers.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-audit-helpers.ts)
4. [engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/engine.ts)
5. [clawti-engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/pg/clawti-engine.ts)

Soft retelling:

1. new `src/server/behavior-kernel-retelling-context.ts`
2. [prompt.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/s2-execution/prompt.ts)
3. [entry-guard.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/entry-guard.ts)
4. engine trace/audit patch points

Acceptance / automation:

1. new `src/behavior/regression/assertions.ts`
2. new `src/behavior/regression/time-harness.ts`
3. [golden-cases.test.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/regression/__tests__/golden-cases.test.ts)
4. selected lower-layer tests that can adopt the helpers

## 7. Priority Ordering

Recommended order:

1. cognitive modifier proposal materializer
2. soft retelling contract summary
3. acceptance/automation helper consolidation

Why:

1. cognitive modifier proposals are the thinnest contract and easiest to close safely
2. soft retelling already has rich runtime truth and mostly needs surfacing
3. regression helper consolidation should come last so it can cover the new cognitive/retelling assertions too

## 8. Scope Boundary

After this phase:

1. `cognitive_modifier_proposals` will have a real downstream staged contract
2. soft retelling will be explicitly modeled as “hard anchors + soft relationship rendering”
3. acceptance philosophy and automation guidance will be encoded as reusable test helpers

After this phase, still out of scope:

1. automatic live application of cognitive modifier proposals
2. a broader public retelling platform outside the hook-based limited path
3. a standalone regression orchestration platform

Date: 2026-03-12

# Limited-Path Contract Deepening Design

## Goal

Deepen three remaining limited-path contract areas that already exist in shape but are still thinner than the full spec:

1. Section `9.5` structured tool-result context
2. Sections `11.4` through `11.8` broader failure-policy node coverage
3. Section `5.x` ownership-discipline generalization beyond the current narrow protected slice

This phase stays inside the limited-path boundary:

1. no new tool execution platform
2. no new product-wide persistence schema
3. no reopening of legacy broad fallback cleanup
4. no cross-product engine rewrite

## 1. Current Implementation Audit

## 1.1 Structured tool-result context (`9.5`)

Current state:

1. S2 input contract already accepts optional `tool_result_context`
2. in both [prompt.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/s2-execution/prompt.ts) and [behavior-kernel-limited-s2-execution.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-s2-execution.ts), that context is still a plain string
3. no structured shape exists for:
   - tool family
   - tool status
   - provenance
   - normalized result summary
4. since tool execution is not yet part of the limited path, this context is effectively dormant

Gap relative to spec:

1. spec Section `9.5` expects richer structured dynamic inputs, including optional tool-backed context
2. plain strings are too weak for replay/debug and too easy to let drift semantically

## 1.2 Broader failure-policy nodes (`11.4` through `11.8`)

Current state:

1. [index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/failure-policy/index.ts) already has the full main node vocabulary:
   - `PRECHECK_FAILED`
   - `TIME_SYNC_FAILED`
   - `S1_TRANSPORT_FAILED`
   - `S1_SCHEMA_INVALID`
   - `PLANNER_FAILED`
   - `TOOL_ORCHESTRATION_FAILED`
   - `TOOL_EXECUTION_FAILED`
   - `S2_TRANSPORT_FAILED`
   - `S2_CONSTRAINT_VIOLATION`
   - `DELIVERY_COMMIT_FAILED`
2. the limited-path user/direct/proactive routing is now strong and trigger-aware
3. internal triggers now cover `heartbeat_tick`, `cron`, and `fact_sync`
4. broader product/default envelope still has thinner orchestration coverage than the spec table implies

Remaining thin spots:

1. some nodes exist in the router but do not yet have a clean runtime-originating path in the limited stack
   - especially tool-related nodes because tool execution is still shape-only
2. `S1_SCHEMA_INVALID` vs `S1_TRANSPORT_FAILED` is modeled, but stage/debug surfaces do not yet consistently expose those distinctions as first-class route-level outcomes
3. broader internal/default route families still rely on narrower current branches than the full spec matrix suggests

Gap relative to spec:

1. the router is largely correct, but the runtime-originating paths and audit surfaces for all nodes are not equally complete
2. the limited slice is stronger than the broader product/default envelope

## 1.3 Ownership discipline generalization (`5.x`)

Current state:

1. [ownership.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/ownership.ts) now protects the critical limited-path fields and invariants
2. limited entry, delivery commit, time sync, public-life bridge, and settlement seams already use `assertOwnership()` / `assertInvariants()`
3. the enforcement is still intentionally concentrated on:
   - critical fields
   - limited-path main transitions
4. the spec ownership matrix is broader than the currently enforced field slice

Remaining thin spots:

1. `cadence_baseline_hours`, `goal_stack.*`, `cognitive_modifiers[*]`, and `threshold_overrides.*` now have more real runtime meaning, but are not yet all part of the protected enforcement slice
2. product/default paths outside the limited path still do not consistently pass through generic ownership assertions
3. the ownership layer still focuses on “must not corrupt the critical fields” more than “all declared owners are enforced everywhere”

Gap relative to spec:

1. enforcement exists, but it is not yet generalized across all state areas that now have dedicated owners
2. the limited path is mostly protected, but the broader ownership story is still partial

## 2. Spec Requirements

## 2.1 Section `9.5` structured dynamic inputs

Spec requires S2 to receive structured execution context, not only freeform stitched prompt text.

For tool-result context this implies:

1. internal context should be structured
2. provenance should be preserved
3. downstream prompt assembly should render a compact explicit summary, not raw ad hoc prose

## 2.2 Sections `11.4` through `11.8`

Spec requires:

1. explicit failure nodes
2. explicit strategy vocabulary
3. persistence-safety rules
4. trigger-dependent resolution behavior
5. node-by-node runtime rules

For this phase, the requirement is not to build tool execution, but to ensure the runtime and audit surfaces can faithfully represent the nodes that already exist in policy.

## 2.3 Section `5`

Spec requires:

1. field ownership by declared owner
2. broad reads are allowed, but writes remain owned
3. state mutation should not silently sprawl across modules

For this phase:

1. ownership should follow newly-realized runtime fields, not just the original critical-field core
2. the limited-path slice should stay the primary focus

## 3. Recommended Approach

Recommended approach:

1. add a structured tool-result context type and prompt projector
2. deepen failure-policy runtime mapping and audit origin points without expanding execution scope
3. extend ownership assertions to the next set of now-real state fields and mutation seams

Why:

1. all three items are contract-deepening work, not new platform work
2. they can reuse existing limited-path seams
3. they make later F2 work cleaner without prematurely implementing new infrastructure

Rejected approach:

1. full tool execution + full failure-table realization + repo-wide ownership proof in one phase
   - reject because that is too large and crosses the current boundary

## 4. Structured Tool-Result Context Design

## 4.1 Add a structured type

Introduce a small structured type for optional limited-path tool result context, for example:

```ts
interface StructuredToolResultContext {
  tool_family: string;
  source: 'tool_result' | 'synthetic_debug' | 'override';
  status: 'success' | 'absent' | 'failed';
  goal_alignment?: string | null;
  user_visible: boolean;
  result_summary: string;
  provenance_label?: string | null;
}
```

Important constraints:

1. this remains optional
2. this does not imply tool execution exists on the limited path
3. this is a structured carrier, not a transport for raw tool payloads

## 4.2 Keep prompt assembly compact

Change prompt assembly so S2 sees:

1. a labeled structured tool-result block when present
2. no raw freeform opaque blob
3. a clear absence state when no tool result exists

Recommended rendering:

1. summarize `tool_family`
2. summarize `status`
3. summarize `goal_alignment`
4. include only `result_summary`, not arbitrary nested payloads

## 4.3 Runtime truth for this phase

For this phase:

1. the structured type becomes the canonical input contract
2. current limited-path runtime may still usually pass `undefined`
3. stage debug and future override work can use the structured form immediately

That closes the contract gap without pretending tool execution exists.

## 5. Broader Failure-Policy Deepening Design

## 5.1 What should improve now

Do not change the core strategy vocabulary again. It is already solid.

Instead improve three things:

1. runtime-origin classification
2. audit exposure
3. node reachability in the limited-path contract

## 5.2 Runtime-origin classification

Add clearer runtime emission points for:

1. `S1_TRANSPORT_FAILED`
2. `S1_SCHEMA_INVALID`
3. `TOOL_ORCHESTRATION_FAILED`
4. `TOOL_EXECUTION_FAILED`

For this phase, tool-related nodes should only be reachable through:

1. structured debug/stage inputs
2. future shape-only branches that explicitly mark tool context as failed or absent

That is enough to make the router table more honest without inventing tool execution.

## 5.3 Audit / trace deepening

Add or strengthen audit fields so each failure records:

1. failure node
2. resolution strategy
3. origin stage
4. whether user-visible delivery was prevented
5. whether any structured tool-result context was discarded

Current `failure_policy` audit already covers much of this. The main addition is explicit origin-stage labeling and structured tool-context discard visibility where applicable.

## 5.4 Limited-path feasibility

Minimal F1-feasible improvements:

1. S1 stage-debug routes can explicitly distinguish transport vs schema failure
2. S2 route/debug paths can preserve node origin with less inference
3. tool-related failure nodes can become representable through structured tool-result context status, even if not produced by live tool execution

## 6. Ownership Discipline Generalization Design

## 6.1 Extend protected ownership surface to newly-real fields

Now that runtime behavior exists for them, extend ownership protection to:

1. `temporal_context.cadence_baseline_hours`
2. `goal_stack.turn_goals`
3. `threshold_overrides.*`

Recommended ownership mapping:

1. `cadence_baseline_hours`
   - owner: cadence learner
2. `goal_stack.turn_goals`
   - owner: turn-goal lifecycle manager
3. `threshold_overrides.*`
   - owner: threshold override manager

## 6.2 Keep scope narrow

Do not try to enforce the full spec matrix at once.

Instead:

1. extend `ownership.ts` with the new field classes
2. add new owner labels only where a dedicated helper now exists
3. wire assertions only in the limited-path seams that already call assertions

This keeps the change aligned with the current architecture.

## 6.3 Additional seams to cover

The next likely limited-path ownership seams are:

1. cadence-learning write before reactive ingestion
2. threshold override refresh before planning
3. turn-goal refresh and finalization around planning
4. cadence-learning write inside delivery commit

These are already centralized enough to assert cleanly.

## 7. Files Likely To Change

Structured tool-result context:

1. [behavior-kernel-limited-s2-execution.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-s2-execution.ts)
2. [prompt.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/s2-execution/prompt.ts)
3. route/debug helpers that may pass structured context later

Failure-policy deepening:

1. [failure-policy/index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/failure-policy/index.ts)
2. [behavior-kernel-audit-helpers.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-audit-helpers.ts)
3. stage-debug / limited-path call sites that now emit node origin more explicitly

Ownership generalization:

1. [ownership.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/ownership.ts)
2. [behavior-kernel-limited-entry.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-entry.ts)
3. [commit.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/delivery/commit.ts)

Tests:

1. failure-policy router tests
2. prompt/system2 tests
3. ownership tests
4. limited-entry and debug-route integration tests

## 8. Priority Ordering

Recommended order:

1. structured tool-result context
2. ownership generalization for the newly-real fields
3. broader failure-policy node origin/audit deepening

Why:

1. structured context is the smallest isolated contract cleanup
2. ownership should track the runtime-state fields that just became real
3. failure-policy deepening benefits from both of those being more explicit first

## 9. Scope Boundary

After this phase:

1. optional tool-result context will be structured instead of a plain string
2. failure-policy coverage will be more faithful to spec node semantics within the limited-path slice
3. ownership enforcement will cover the next meaningful state fields, not just the original critical subset

After this phase, the following will still remain out of scope:

1. live tool orchestration/runtime execution
2. full replay/override-driven tool result substitution platform
3. repo-wide ownership enforcement across every non-limited engine path
4. full broader product/default failure-matrix realization outside the limited-path scope

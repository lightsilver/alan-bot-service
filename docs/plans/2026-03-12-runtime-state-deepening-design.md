Date: 2026-03-12

# Runtime State Deepening Design

## Goal

Deepen the remaining F1-feasible runtime-state behavior in Section 4 without changing persistence schema, store interfaces, or the limited-path authority order.

This phase covers:

1. `4.4` `temporal_context.cadence_baseline_hours`
2. `4.10` `threshold_overrides`
3. `4.7` `goal_stack.turn_goals`

This phase does **not** build:

1. a general state-policy platform
2. long-term agenda planning beyond the current limited path
3. a new threshold engine architecture
4. new persistence tables or schema migrations

## 1. Current Implementation Audit

## 1.1 `cadence_baseline_hours`

Current state:

1. field exists in [types.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/types.ts)
2. defaults to `24` in:
   - [store.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/store.ts)
   - [bootstrap-from-package.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/bootstrap-from-package.ts)
3. it is currently read by [manager.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/await-contract/manager.ts) to derive await-contract soft/hard expiry windows
4. no module currently learns or updates it

Gap relative to spec:

1. spec says it is a learned relationship baseline
2. ownership matrix says it belongs to a relationship cadence learner
3. current value is static bootstrap only

## 1.2 `threshold_overrides`

Current state:

1. field exists in [types.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/types.ts)
2. it is initialized and persisted by the state store
3. it is not materially consumed by planner, trigger policy, or time-sync
4. there is no manager that creates, refreshes, or clears overrides

Gap relative to spec:

1. spec defines it as sparse dynamic threshold offsets
2. ownership matrix assigns it to a policy / behavior-threshold manager
3. current behavior is shape-only

## 1.3 `turn_goals`

Current state:

1. `goal_stack.turn_goals` exists in the runtime state schema
2. planner reads it directly for outing gating in [index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/index.ts)
3. tests set it manually to simulate current-turn intent
4. no runtime code creates, refreshes, consumes, or expires it

Gap relative to spec:

1. spec says `turn_goals` are ephemeral
2. current code treats them as manually-preloaded state
3. there is no lifecycle, so goals can become sticky unless overwritten externally

## 2. Spec Requirements

## 2.1 `cadence_baseline_hours`

Spec requirements:

1. learned baseline interaction rhythm for this relationship
2. slow-learning variable
3. used by Time Sync, Event Processor, and Planner

Implication for this phase:

1. updates should be conservative
2. the learner should rely on already-observed message timing, not inferred social semantics
3. it should not thrash from single events

## 2.2 `turn_goals`

Spec requirements:

1. ephemeral
2. frequently rewritten by current context
3. planner-visible but subordinate to domain policy and hard boundaries

Implication for this phase:

1. we need creation, consumption, and expiry semantics
2. lifecycle can stay small and deterministic
3. current limited-path planner should not have to own mutation directly

## 2.3 `threshold_overrides`

Spec requirements:

1. sparse key-value object
2. relative offsets, not absolute thresholds
3. recommended range `-30..30`
4. only active overrides should be stored

Implication for this phase:

1. we need a small controlled vocabulary
2. overrides should be derived from state/context, not manually accumulated forever
3. manager should compute and prune them rather than allow arbitrary drift

## 3. Design Decision

Recommended approach:

1. add three small runtime helpers:
   - cadence learner
   - threshold override manager
   - turn goal lifecycle manager
2. wire them into existing limited-path state mutation seams
3. keep them runtime-only and deterministic

Why:

1. these fields already exist in the state record
2. the limited path already has clear mutation checkpoints
3. this closes the F1 gap without introducing a new subsystem

Rejected approach:

1. embed all three behaviors ad hoc inside planner/time-sync/event-processor
   - reject because ownership would blur immediately
2. build a general-purpose “behavior manager” platform now
   - reject because it is too large for the current scope

## 4. Proposed Runtime Behavior

## 4.1 Cadence Learner

Add a small relationship cadence learner module, for example:

`src/behavior/state/cadence-learner.ts`

Input:

1. previous runtime state
2. current event timestamp
3. whether the observed event is user-originated or character-visible output

Minimal learning rule:

1. only learn when there is a prior comparable interaction anchor
2. compute observed gap in hours from the most relevant last interaction marker
3. clamp observed gap into a sane band, for example `0.25 .. 168`
4. update baseline using a slow EMA-like step
   - example: `next = current * 0.85 + observed * 0.15`
5. clamp final `cadence_baseline_hours` into a bounded range, for example `1 .. 72`

Recommended observed anchors:

1. for user-originated turns:
   - compare current user turn timestamp against `last_user_message_at` if present
   - otherwise fall back to `last_character_message_at`
2. for committed outgoing replies:
   - compare committed character timestamp against `last_character_message_at`
   - otherwise fall back to `last_user_message_at`

Why this is enough:

1. await-contract timing already consumes this field
2. the learner stays slow and relationship-local
3. it does not require message history scans or new persistence

Integration points:

1. after user-turn ingestion on the reactive path
2. after delivery commit on outgoing committed reply paths

Ownership:

1. learner owns only `temporal_context.cadence_baseline_hours`
2. assertions should continue to protect that ownership if extended later

## 4.2 Threshold Override Manager

Add a small threshold override manager module, for example:

`src/behavior/state/threshold-overrides.ts`

This manager should compute a sparse override map from current runtime state rather than mutating arbitrary keys incrementally.

Recommended initial vocabulary:

1. `trigger_initiative`
2. `trigger_protest`
3. `trigger_repair`
4. `trigger_closure`

These names align with the spec’s relative-offset idea and map naturally to limited-path planner thresholds.

Minimal derivation rules:

1. high `rupture_load` or low `safety_score`
   - lower initiative / soft-contact willingness
   - raise protest/withdrawal sensitivity
2. strong active hurt/anxiety tags
   - lower closure ease
   - raise reassurance/repair sensitivity
3. strong recent interaction momentum and high trust/safety
   - slightly lower initiative threshold
4. resolved/expired await strain or high boundary pressure
   - raise initiative threshold

Recommended constraints:

1. only emit keys whose offset is non-zero
2. clamp each value to `-30 .. 30`
3. keep object size intentionally tiny

Planner integration:

1. planner should read overrides through a helper instead of hardcoding state-only comparisons everywhere
2. for this phase, keep the effect narrow:
   - initiative-related overrides can bias low-pressure vs closure/withdrawal edges
   - protest/repair overrides can bias ambiguous mid-band rule decisions

Time Sync / Event Processor integration:

1. they do not need to read overrides directly in this phase
2. they only trigger recomputation after state changes

Recommended behavior model:

1. manager is pure: `deriveThresholdOverrides(state) -> sparse map`
2. orchestration writes the returned map back into `state.threshold_overrides`

That keeps ownership and testing simple.

## 4.3 Turn Goal Lifecycle

Add a small turn-goal lifecycle manager, for example:

`src/behavior/state/turn-goals.ts`

Minimal lifecycle:

1. creation
   - derive ephemeral turn goals from current event/context where there is already a runtime signal
   - initial F1 case: create `propose_public_dispatch` only when a compatible public-life/goal context already exists
2. consumption
   - when planner actually emits an outing blueprint, consume the matching turn goal
3. expiry
   - clear turn goals when the turn settles if they were not refreshed by the current event

Recommended pragmatic model:

1. treat `turn_goals` as “current-turn only”
2. on each accepted user/direct turn:
   - start from `[]`
   - derive the next ephemeral set from current state + event interpretation
3. after planner output:
   - remove consumed goals
4. on committed outgoing reply or end-of-turn save:
   - persist the post-consumption set

This avoids timestamping or extra metadata while still giving `turn_goals` a real lifecycle.

Why not store per-goal TTL metadata:

1. schema change would be needed
2. user explicitly asked to stay within the current state shape
3. current F1 need is “ephemeral lifecycle,” not a rich agenda object

## 5. Proposed Wiring

## 5.1 Reactive limited path

Best current seam:

[behavior-kernel-limited-entry.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-entry.ts)

Order recommendation:

1. load base state
2. run cadence learner for user-originated timing update candidate
3. run ingestion
4. run event processor
5. derive threshold overrides from the updated state
6. refresh ephemeral `turn_goals`
7. save settled state
8. run planner
9. consume turn goals based on planner output before final save if needed

This keeps all three features inside the limited-path entry seam that already owns the main reactive state transition.

## 5.2 Proactive limited path

Best seam:

[behavior-kernel-limited-entry.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-entry.ts) proactive branch

Recommended scope:

1. proactive path should not learn user cadence from synthetic scheduler ticks
2. proactive committed reply may still update cadence baseline after actual delivery commit
3. proactive path may use threshold overrides and consume turn goals if any exist, but should not invent new user-turn goals

## 5.3 Delivery commit

Best seam:

[commit.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/delivery/commit.ts)

Recommended addition:

1. after a real committed outgoing message, update `cadence_baseline_hours` conservatively using the character-side observed cadence
2. do not couple threshold manager or turn-goal refresh to delivery commit

## 6. Files Likely To Change

Core runtime helpers:

1. new [cadence-learner.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/cadence-learner.ts)
2. new [threshold-overrides.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/threshold-overrides.ts)
3. new [turn-goals.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/state/turn-goals.ts)

Runtime integration:

1. [behavior-kernel-limited-entry.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-limited-entry.ts)
2. [commit.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/delivery/commit.ts)
3. possibly [index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/index.ts) for narrow threshold-override reads

Tests:

1. new cadence learner unit tests
2. new threshold override manager unit tests
3. new turn-goal lifecycle unit tests
4. planner tests for threshold-override effects and consumed turn-goal behavior
5. limited-entry integration tests proving lifecycle and cadence updates happen in the live path

## 7. Testing Requirements

Required tests:

1. cadence learner updates slowly and remains bounded
2. cadence learner ignores missing or invalid anchors
3. delivery commit can update cadence baseline after a real committed message
4. threshold manager emits sparse overrides only
5. threshold override values stay within `-30 .. 30`
6. planner behavior changes only at intended ambiguous boundaries when overrides are present
7. turn goals refresh per turn rather than sticking indefinitely
8. consumed turn goals are removed after planner use
9. unrelated turns clear stale ephemeral turn goals

## 8. Scope Boundary

After this phase:

1. `cadence_baseline_hours` will be a slow learner rather than a bootstrap constant
2. `threshold_overrides` will become a real sparse runtime influence surface
3. `turn_goals` will have a minimal ephemeral lifecycle

After this phase, the following will still remain out of scope:

1. a large threshold-policy engine
2. rich agenda planning across many future turns
3. schema changes for goal TTL metadata
4. non-limited-path adoption across the full product matrix

## Recommendation

Implement in this order:

1. cadence learner
2. turn-goal lifecycle
3. threshold override manager

Why:

1. cadence has the clearest current consumer already
2. turn-goal lifecycle removes an obvious correctness gap in current planner inputs
3. threshold overrides should come last so they can read the now-more-real temporal and goal state rather than a mostly static baseline

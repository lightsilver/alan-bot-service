# Limited Entry Plan Adjustment Extraction Design

## Purpose

Keep limited-entry orchestration moving toward stable seams without changing planner routing, act selection, or reply behavior.

This slice extracts the remaining plan-adjustment helpers from `src/server/behavior-kernel-limited-entry.ts` into a dedicated module so limited entry stays focused on orchestration.

## Scope

In scope:

- extract `applyLimitedEntryPlanOverrides`
- extract `applyRetellingUserReturnAdjustments`
- extract `applyReciprocityGuardToLowPressureWarmth`
- add direct unit coverage for the extracted module
- update limited-entry orchestration to consume the new seam

Out of scope:

- changing act routes
- expanding explainability taxonomy
- changing validator behavior
- changing API contracts

## Approach Options

### Option 1: Keep helpers inline

Pros:

- no file churn

Cons:

- limited-entry orchestration keeps accumulating policy-shaped helper logic
- helper behavior remains coupled to the orchestration file
- direct unit testing stays awkward

### Option 2: Extract a dedicated plan-adjustment module

Pros:

- matches the current mainline extraction pattern
- keeps orchestration file focused on state load, planner call, adjustment chain, and persistence
- enables direct helper tests without going through full limited-entry integration

Cons:

- one more server-layer seam to maintain

### Option 3: Fold adjustments into planner or validator

Pros:

- fewer post-planner transformation steps

Cons:

- violates current mainline shape
- mixes limited-path orchestration policy into planner/validator responsibilities
- higher regression risk than this slice needs

## Recommendation

Use Option 2.

The current mainline is already extracting limited-entry decision seams outward. Plan-adjustment extraction is the smallest next step that improves structure without changing runtime behavior.

## Design

Create `src/server/behavior-kernel-limited-plan-adjustments.ts` as a narrow helper module.

Exports:

- `applyLimitedEntryPlanOverrides(basePlan)`
- `applyRetellingUserReturnAdjustments(input)`
- `applyReciprocityGuardToLowPressureWarmth(input)`

`src/server/behavior-kernel-limited-entry.ts` remains the orchestrator:

1. load and ingest state
2. process interpretation and planner output
3. build decision basis
4. apply the extracted adjustment chain
5. persist retelling consumption
6. return auditable result

## Testing

Add direct unit coverage for the extracted module:

- hard-constraint override keeps limited entry bounded
- social retelling user-return warms to `soft_personal_return`
- low-pressure warmth downgrades when no relationship return window exists

Keep existing focused integration coverage in limited-entry/runtime/api tests unchanged.

# Limited Entry Retelling Hook Flow Extraction Design

## Purpose

Continue shrinking `behavior-kernel-limited-entry.ts` by extracting the remaining public-life retelling hook I/O seam without changing planner behavior or layer ownership.

## Scope

In scope:

- extract pending retelling hook load/consume flow used by limited entry
- add direct unit coverage for the extracted helper
- keep `resolveActRule` and `planReplyBehavior` in limited entry

Out of scope:

- changing planner act routing
- moving planning into public-life
- changing retelling consumption semantics

## Options

### Option 1: Extract a limited-entry retelling hook flow helper

Pros:

- keeps `behavior-kernel-limited-entry.ts` narrower
- extracts the remaining public-life I/O seam cleanly
- preserves current layer boundaries

Cons:

- adds one more small helper module

### Option 2: Extract only pending-hook loading

Pros:

- smallest code movement

Cons:

- leaves the consumption half inline
- seam stays incomplete

### Option 3: Reuse `public-life/planner-retelling-flow.ts`

Pros:

- less duplicated retelling handling code

Cons:

- that helper owns planning, which limited entry should still own
- would force a larger shape change than this slice needs

## Recommendation

Use Option 1.

It is the cleanest seam extraction that still keeps limited-entry as the planner orchestrator.

## Design

Create `src/server/behavior-kernel-limited-retelling-hook-flow.ts` with two helpers:

- `loadLimitedPendingRetellingHook(...)`
- `recordLimitedRetellingHookConsumption(...)`

`behavior-kernel-limited-entry.ts` should:

1. build processed state
2. load pending retelling hook through the helper
3. run rule resolution and planning
4. record hook consumption through the helper

This keeps public-life I/O out of the entry orchestrator while preserving current control flow.

## Testing

Add direct tests for the new helper covering:

- loading the first pending hook for the character/user scope
- consuming the hook only when the planner marks `retelling_hook_consumed = true`
- leaving hooks pending when the planner does not consume them

Keep existing limited-entry integration coverage unchanged.

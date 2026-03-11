# Limited Entry Legacy S1 Adapter Extraction Design

## Purpose

Continue shrinking limited-entry orchestration without changing behavior.

This slice extracts the legacy System 1 adapter out of `src/server/behavior-kernel-limited-entry.ts` so the entry file stays focused on orchestration and composition.

## Scope

In scope:

- extract `mapLegacySystem1ToBehaviorInterpretation`
- add direct unit coverage for the extracted adapter module
- update limited-entry orchestration to import the adapter

Out of scope:

- changing S1 mapping semantics
- changing planner routing
- changing explainability or validator behavior

## Options

### Option 1: Keep adapter inline

Pros:

- no file movement

Cons:

- limited-entry orchestration still owns legacy-adapter logic
- adapter behavior remains coupled to orchestration tests

### Option 2: Extract dedicated legacy-S1 adapter module

Pros:

- matches the current mainline extraction pattern
- keeps orchestration file narrower
- makes legacy mapping independently testable

Cons:

- adds one more server-layer module

### Option 3: Move adapter into behavior/event-processor layer

Pros:

- places interpretation-adjacent code closer to behavior modules

Cons:

- blurs the line between limited-entry legacy adaptation and canonical behavior processing
- larger architectural move than this slice needs

## Recommendation

Use Option 2.

This is the smallest seam still left in `behavior-kernel-limited-entry.ts`, and it improves structure without touching runtime behavior.

## Design

Create `src/server/behavior-kernel-limited-s1-adapter.ts` with:

- `mapLegacySystem1ToBehaviorInterpretation(input)`

`behavior-kernel-limited-entry.ts` should import the adapter and continue using it exactly once before event processing.

## Testing

Add direct unit tests for the new adapter module covering:

- warm low-conflict -> `soft_approach`
- trust + hurt -> `accept_repair_but_mark_hurt`
- low trust + high hurt -> `hurt_and_withdrawing`

Keep the existing limited-entry integration tests, but remove adapter-only assertions from the orchestration test file.

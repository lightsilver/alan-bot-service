Date: 2026-03-12

# Regression Matrix Expansion Design

## Goal

Expand the regression matrix toward the full Section 10 contract in `docs/debug/specs/alan-behavior-engine-dev-spec.md`, now that the limited-path V1 core is complete.

This slice is about:

1. identifying which Section 10 cases are still not encoded,
2. deciding which current test surfaces should absorb them,
3. prioritizing the missing cases by value and feasibility.

This slice is **not** about implementing the cases yet.

## Current Coverage Summary

The current mainline already covers:

1. all named golden cases currently encoded as `BR-001` through `BR-010`
2. full act-level content-frame pass/fail matrix for all 11 implemented V1 acts
3. limited-path contract coverage across planner, S2 validation, failure policy, observability, and trigger handling

Primary evidence:

- `src/behavior/regression/cases.ts`
- `src/behavior/regression/__tests__/golden-cases.test.ts`
- `src/behavior/regression/__tests__/content-frame-matrix.test.ts`
- supporting integration suites in:
  - `src/server/__tests__/engine-behavior-runtime.test.ts`
  - `src/server/__tests__/engine-proactive-limited.test.ts`
  - `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

## What Section 10 Still Lacks

Section 10 no longer has a big “missing mandatory cases” problem. The remaining gap is:

1. some specific candidate cases in `10.6` are not yet encoded,
2. some validation layers from `10.4` are not asserted uniformly across the matrix,
3. the automation/tooling guidance in `10.8` is only partially realized.

## 1. Specific Spec Cases Not Yet Covered

## 1.1 Unread vs Read-But-Ignored Delay Split

Spec source:

- `10.6 Additional Candidate Cases`
  - `unread vs read-but-ignored delay split`

Current status:

- Not covered as a golden case
- Not represented in current runtime state schema as an explicit read/open state distinction

Why missing:

- the current engine has no explicit read-receipt / message-open / seen-but-ignored signal in runtime state or event model

Classification:

- `BLOCKED` for full regression encoding at the intended fidelity

Needed first:

- infrastructure for read/open state semantics or an explicit equivalent signal

Suggested future case id:

- `BR-011`

## 1.2 Night-Time Low-Urgency Await Contract Under Sleep-Aware Pause

Spec source:

- `10.6 Additional Candidate Cases`
  - `night-time low-urgency await contract under sleep-aware pause`

Current status:

- Not covered as a golden case
- `sleep_pause_enabled` exists in await contract shape
- Time Sync does not currently implement sleep-aware pause semantics

Why missing:

- the state shape exists, but the actual pause behavior is not implemented

Classification:

- `SHAPE_ONLY` at the runtime layer
- regression case currently `PARTIAL` / not encoded

Suggested future case id:

- `BR-012`

## 1.3 Repair After Prolonged Rupture With Low Trust And Low Safety

Spec source:

- `10.6 Additional Candidate Cases`
  - `repair after prolonged rupture with low trust and low safety`

Current status:

- Not encoded as a golden case
- current suite has strong repair coverage for delayed repair and repair warmth/cooldown gates
- but not this specific “repair under weak relationship depth and damaged safety/trust” scenario

Why missing:

- existing cases focus on:
  - delayed repair after breach
  - high-rupture withdrawal
  - repair warmth / cooldown / residual-hurt gates
- they do not pin the low-trust, low-safety prolonged rupture recovery path explicitly

Classification:

- `MISSING`

Suggested future case id:

- `BR-013`

## 1.4 Validation-Layer Completeness Per Case

Spec source:

- `10.4 Validation Layers Per Case`

Current status:

- current harness validates:
  - state-direction expectations
  - structural planner/S2 expectations
  - optional rule id / await / drop / hook consumption / domain policy
- but it does not uniformly assert each named layer explicitly for every case:
  - Time Sync layer
  - S1 plausibility/bounds layer
  - Planner layer
  - S2 layer
  - Persistence layer

Why this matters:

- coverage exists, but not always in the same structured per-case format the spec describes

Classification:

- `PARTIAL`

## 1.5 Automation Guidance Gaps

Spec source:

- `10.8 Automation Guidance`

Current status:

- fixed initial state fixtures: yes
- synthetic time advancement: only simple one-step `now` control, not a richer multi-step harness
- mock/controlled S1/S2 outputs: partly yes through fixtures and validation
- structural output assertions: yes
- state-delta assertions: yes, but not as a richer generalized DSL

Remaining automation gaps:

1. richer synthetic time advancement beyond one-step `now`
2. a more explicit per-layer assertion format
3. easier multi-stage replay/inspection tooling for regression cases

Classification:

- `PARTIAL`

## 2. Existing Test Files To Extend

## 2.1 Primary regression harness files

These should absorb the next golden cases:

- `src/behavior/regression/cases.ts`
- `src/behavior/regression/__tests__/golden-cases.test.ts`
- `fixtures/states/`
- `fixtures/events/`
- `fixtures/expected/`

This is the correct place for:

1. `BR-012` sleep-aware pause case
2. `BR-013` prolonged rupture low-trust repair case

And eventually:

3. `BR-011` unread vs ignored split, once the runtime can express it

## 2.2 Supporting layer tests

These should be extended when the missing cases require lower-level contracts before a golden case is meaningful.

### For sleep-aware pause

- `src/behavior/time-sync/__tests__/time-sync.test.ts`

Why:

- the spec case depends on real Time Sync semantics that do not yet exist

### For unread vs ignored split

Likely future files, once infrastructure exists:

- intake or event model tests
- runtime state tests
- possibly new read/open state handling tests

This is not immediately actionable in the current codebase.

### For prolonged rupture repair recovery

Potential supporting extensions:

- `src/behavior/event-processor/__tests__/event-processor.test.ts`
- `src/server/__tests__/engine-behavior-runtime.test.ts`

Why:

- these can lock the state/interpretation direction before or alongside the new golden case

## 2.3 Existing content-frame matrix

- `src/behavior/regression/__tests__/content-frame-matrix.test.ts`

Current status:

- already broad for act-level frame pass/fail

Recommendation:

- do not use this as the primary place for the missing Section 10 cases
- only extend it if a new case needs additional frame-failure examples

## 3. Priority Ordering

## Priority 1: `BR-013` Repair After Prolonged Rupture With Low Trust And Low Safety

Why first:

1. directly named in Section 10.6
2. high behavioral value for relationship-state realism
3. can be implemented with current infrastructure
4. complements the existing repair / withdrawal / rupture matrix well

Expected files:

- `fixtures/states/br-013-*.json`
- `fixtures/events/br-013-*.json`
- `fixtures/expected/br-013-*.json`
- `src/behavior/regression/cases.ts`
- `src/behavior/regression/__tests__/golden-cases.test.ts`

## Priority 2: Validation-Layer Completeness On Existing Golden Cases

Why second:

1. no new engine behavior required
2. improves confidence in the cases that already exist
3. aligns the suite more closely with Section 10.4 without introducing new state machinery

Expected files:

- `src/behavior/regression/cases.ts`
- `src/behavior/regression/__tests__/golden-cases.test.ts`

Focus:

1. make Time Sync assertions more explicit
2. make S1/planner layer expectations more explicit per case
3. standardize structural assertions where they are currently thin

## Priority 3: `BR-012` Night-Time Low-Urgency Await Contract Under Sleep-Aware Pause

Why third:

1. explicitly named by the spec
2. valuable for await-contract realism
3. currently blocked by missing sleep-aware pause behavior, but still feasible without a brand-new platform

Expected files:

- `src/behavior/time-sync/__tests__/time-sync.test.ts`
- then the regression harness files above

Dependency:

- implement sleep-aware pause behavior first

## Priority 4: Automation Guidance Improvements

Why fourth:

1. useful multiplier after more cases exist
2. less urgent than adding the highest-value missing case
3. can be done incrementally

Possible areas:

1. richer synthetic time tooling
2. per-layer assertion helpers
3. clearer case-execution traces inside the harness

## Priority 5: `BR-011` Unread vs Read-But-Ignored Delay Split

Why last:

1. explicitly named by the spec
2. currently blocked by missing read/open state infrastructure
3. not actionable as a faithful regression until the engine can represent that difference

Dependency:

- new runtime/event/control-plane support for read/open state or equivalent signal

## 4. Recommended Next Implementation Slice

The best next regression slice is:

1. add `BR-013`
2. strengthen validation-layer completeness on the current `BR-001` through `BR-010`

This gives the highest immediate value without waiting on new infrastructure.

After that:

1. add sleep-aware pause behavior
2. encode `BR-012`

And only later:

1. add unread vs ignored infrastructure
2. encode `BR-011`

## 5. Bottom Line

There are no missing named mandatory golden cases in Section 10.5 anymore.

The remaining Section 10 gaps are:

1. `BR-011` unread vs read-but-ignored delay split
2. `BR-012` night-time low-urgency await contract under sleep-aware pause
3. `BR-013` repair after prolonged rupture with low trust and low safety
4. incomplete per-case assertion depth relative to Section 10.4
5. partial automation/tooling relative to Section 10.8

The next practical regression work should start with `BR-013` plus stronger validation-layer assertions on the current matrix.

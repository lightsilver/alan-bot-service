# Content Frame Projector Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move limited content-frame projection out of `src/behavior/entry-guard.ts` into the same projector module used by other limited explainability projections.

**Architecture:** Extend `src/behavior/entry-guard-projectors.ts` with `BehaviorKernelLimitedContentFrame` and `projectLimitedContentFrame()`. Keep `entry-guard.ts` as the type/re-export surface so existing imports remain stable.

**Tech Stack:** TypeScript, Vitest

---

### Task 1: Add a failing content-frame projector test

**Files:**
- Modify: `src/behavior/__tests__/entry-guard-projectors.test.ts`

**Step 1: Write the failing test**

- Add one test that projects `core_message`, `emotional_tone`, `must_avoid`, `question_budget`, `reply_length`, and `delivery_style` from a `ReplyBehaviorPlan`

**Step 2: Run test to verify it fails**

Run: `npm test -- src/behavior/__tests__/entry-guard-projectors.test.ts`
Expected: FAIL because `projectLimitedContentFrame()` is not exported from the new projector module yet

### Task 2: Implement minimal extraction

**Files:**
- Modify: `src/behavior/entry-guard-projectors.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Move content-frame projection**

- Add `BehaviorKernelLimitedContentFrame`
- Add `projectLimitedContentFrame()`
- Re-export from `entry-guard.ts`

**Step 2: Run targeted tests**

Run: `npm test -- src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 3: Run focused verification

**Files:**
- Test: `src/behavior/planner/__tests__/planner.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Run focused verification**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`

**Step 2: Run typecheck**

Run: `npm run typecheck`

**Step 3: Verify results**

- Confirm regression remains green
- Confirm `tsc --noEmit` exits `0`

# Repair User Return Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Distinguish unsolicited user-return repair from ordinary warm repair in the limited kernel audit/explainability path without changing act routing or reply tone buckets.

**Architecture:** Detect a repair-specific return signal from pre-state timing in limited-entry, expose it in decision basis, and project it to a new repair reason family and summary in entry-guard. Keep `repair_acknowledgement` and `warm_reflective` behavior intact.

**Tech Stack:** TypeScript, Vitest, Alan limited-entry runtime, api-v1 audit surface

---

### Task 1: Add failing tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

- Add one limited-entry unit test for unsolicited repair return
- Add one runtime integration test for the new repair reason family / summary
- Add api-v1 contract assertions for the new decision-basis field

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the new repair return signal and reason family do not exist yet

**Step 3: Write minimal implementation**

- Add `user_initiated_repair_return_window`
- Add `repair_user_return` projection in entry-guard
- Keep reply tone unchanged

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 2: Run focused verification

**Files:**
- Test: `src/behavior/planner/__tests__/planner.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Run focused verification**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`

**Step 2: Run typecheck**

Run: `npm run typecheck`

**Step 3: Verify results**

- Confirm targeted tests pass
- Confirm `tsc --noEmit` exits `0`

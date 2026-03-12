# Retelling Social Return Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a middle retelling relationship layer for `social_echo_return + medium + user-return window` so limited retelling can feel more personally received without escalating to `bright_return`.

**Architecture:** Keep the slice in limited-entry and entry-guard. Detect a narrow social-return buffer from pre-state timing plus hook metadata, project it into decision basis and explainability, and add one new constrained fallback tone in limited-reply.

**Tech Stack:** TypeScript, Vitest, Alan limited-entry runtime, api-v1 audit contract

---

### Task 1: Add failing tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

- Add one limited-entry unit test for `social_echo_return + medium + user-return window`
- Add one limited-reply fallback test for the new mid-tone retelling
- Add one runtime integration test for the new reason family / summary / reply
- Add api-v1 contract assertions for the new decision-basis boolean

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the new social retelling buffer and tone do not exist yet

**Step 3: Write minimal implementation**

- Add `social_retelling_return_buffer`
- Add a new retelling reason family and summary
- Add a new mid-level retelling fallback tone

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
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

- Confirm all targeted tests pass
- Confirm `tsc --noEmit` exits `0`

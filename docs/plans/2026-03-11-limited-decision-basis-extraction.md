# Limited Decision Basis Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract limited decision-basis derivation out of `src/server/behavior-kernel-limited-entry.ts` into a dedicated module without changing runtime behavior.

**Architecture:** Introduce a pure server-side helper that computes `decision_basis` from pre-state, post-state, interpretation, retelling hook, and resolved act type. Keep `runBehaviorKernelLimitedEntry()` as the orchestration entrypoint, and use existing runtime/api tests as regression coverage plus a new focused unit test for the helper.

**Tech Stack:** TypeScript, Vitest, Alan limited-entry runtime path

---

### Task 1: Add a failing helper test

**Files:**
- Create: `src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`

**Step 1: Write the failing test**

- Add a test covering repair user-return projection
- Add a test covering social retelling user-return projection

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`
Expected: FAIL because the helper module does not exist yet

### Task 2: Implement minimal extraction

**Files:**
- Create: `src/server/behavior-kernel-limited-decision-basis.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write minimal implementation**

- Move the decision-basis type input/output seam and computation into the new module
- Keep `runBehaviorKernelLimitedEntry()` behavior unchanged apart from delegating to the helper

**Step 2: Run targeted tests**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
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

- Confirm tests remain green
- Confirm `tsc --noEmit` exits `0`

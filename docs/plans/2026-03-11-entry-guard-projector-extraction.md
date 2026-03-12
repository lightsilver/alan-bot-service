# Entry Guard Projector Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract limited explainability projector logic out of `src/behavior/entry-guard.ts` into a dedicated module without changing behavior.

**Architecture:** Keep `entry-guard.ts` as the contract/types surface for kernel entry, but move `projectLimitedReasonFamily()`, `projectLimitedDecisionSummary()`, and `projectLimitedStabilityBand()` into a new projector module. Re-export from `entry-guard.ts` so call sites stay stable.

**Tech Stack:** TypeScript, Vitest

---

### Task 1: Add a failing projector test

**Files:**
- Create: `src/behavior/__tests__/entry-guard-projectors.test.ts`

**Step 1: Write the failing test**

- Cover one retelling social-return case
- Cover one repair user-return case
- Cover one soft-contact cooling case

**Step 2: Run test to verify it fails**

Run: `npm test -- src/behavior/__tests__/entry-guard-projectors.test.ts`
Expected: FAIL because the new projector module does not exist yet

### Task 2: Implement minimal extraction

**Files:**
- Create: `src/behavior/entry-guard-projectors.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Move the projector logic**

- Move reason family, decision summary, and stability band projection into the new module
- Re-export them from `entry-guard.ts`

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

- Confirm targeted regression remains green
- Confirm `tsc --noEmit` exits `0`

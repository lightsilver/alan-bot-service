# Limited Entry Plan Adjustment Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract limited-entry plan-adjustment helpers into their own module without changing runtime behavior.

**Architecture:** Keep `behavior-kernel-limited-entry.ts` as orchestration only, and move the post-planner adjustment chain into a dedicated helper module with direct unit coverage. Preserve the existing adjustment order and behavior.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the extracted adjustment seam

**Files:**
- Create: `src/server/__tests__/behavior-kernel-limited-plan-adjustments.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`

**Step 1: Write the failing test**

Add direct tests for:

- `applyLimitedEntryPlanOverrides`
- `applyRetellingUserReturnAdjustments`
- `applyReciprocityGuardToLowPressureWarmth`

Point the tests at the new module path before it exists.

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-plan-adjustments.test.ts`

Expected: FAIL because the new module does not exist yet.

**Step 3: Commit**

Do not commit yet.

### Task 2: Extract the helper module with minimal code motion

**Files:**
- Create: `src/server/behavior-kernel-limited-plan-adjustments.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write minimal implementation**

Move the three helper functions into the new module and export them. Update limited entry to import them from the new module. Keep function signatures and adjustment order unchanged.

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-plan-adjustments.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts`

Expected: PASS

### Task 3: Run focused verification for the slice

**Files:**
- Verify only

**Step 1: Run focused tests**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`

Expected: PASS

**Step 2: Run typecheck**

Run: `npm run typecheck`

Expected: PASS

**Step 3: Commit**

Suggested commit:

```bash
git commit -m "refactor(behavior): extract limited entry plan adjustments"
```

# Behavior Planner Act Resolution Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract planner act-type routing into a testable `resolveActType()` seam without changing current behavior.

**Architecture:** Add a pure act-resolution helper inside the planner module, route the existing builders through it, and lock behavior with direct unit tests and existing planner regression tests.

**Tech Stack:** TypeScript, Vitest, existing planner/builders

---

### Task 1: Add act-resolution red tests

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Test: `src/behavior/planner/__tests__/planner.test.ts`

**Step 1: Write the failing test**
- Add direct tests for `resolveActType()` covering the currently implemented four paths.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts`
Expected: FAIL because `resolveActType()` does not exist yet.

**Step 3: Write minimal implementation**
- Export a new pure helper returning the current act type routing.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts`
Expected: PASS

### Task 2: Route planner through `resolveActType()`

**Files:**
- Modify: `src/behavior/planner/index.ts`
- Test: `src/behavior/planner/__tests__/planner.test.ts`

**Step 1: Write the failing test**
- Add a regression assertion showing `planReplyBehavior()` still selects the same builders for the same cases.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts`
Expected: FAIL

**Step 3: Write minimal implementation**
- Replace the inlined nested routing in `planReplyBehavior()` with a `resolveActType()` call plus small builder dispatch.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts`
Expected: PASS

### Task 3: Focused regression verification

**Files:**
- Verify only

**Step 1: Run focused suite**
Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: PASS

**Step 2: Run typecheck**
Run: `npm run typecheck`
Expected: PASS

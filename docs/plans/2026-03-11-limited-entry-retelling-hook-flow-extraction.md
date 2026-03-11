# Limited Entry Retelling Hook Flow Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract the limited-entry retelling hook load/consume flow into its own helper without changing runtime behavior.

**Architecture:** Move the public-life retelling hook I/O into a dedicated server helper, keep planner/rule resolution inside limited entry, and add direct unit coverage for the extracted hook flow.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the extracted hook-flow seam

**Files:**
- Create: `src/server/__tests__/behavior-kernel-limited-retelling-hook-flow.test.ts`

**Step 1: Write the failing test**

Add direct tests for:

- loading the first pending retelling hook
- consuming it when `retelling_hook_consumed` is true
- leaving it pending when `retelling_hook_consumed` is false

Point the tests at the new module path before it exists.

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-retelling-hook-flow.test.ts`

Expected: FAIL because the new module does not exist yet.

### Task 2: Extract the helper module with minimal code motion

**Files:**
- Create: `src/server/behavior-kernel-limited-retelling-hook-flow.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write minimal implementation**

Create the hook-flow helper and update limited entry to use it for pending-hook load and post-plan consumption. Keep rule resolution and planning order unchanged.

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-retelling-hook-flow.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts`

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
git commit -m "refactor(behavior): extract limited retelling hook flow"
```

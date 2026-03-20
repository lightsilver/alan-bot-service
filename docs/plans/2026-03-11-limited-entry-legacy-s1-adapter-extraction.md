# Limited Entry Legacy S1 Adapter Extraction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract the legacy System 1 adapter from limited-entry orchestration without changing behavior.

**Architecture:** Move the legacy S1 mapping helper into a dedicated server-layer adapter module, keep `behavior-kernel-limited-entry.ts` as orchestration, and add direct unit coverage for the extracted adapter.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the extracted adapter seam

**Files:**
- Create: `src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`

**Step 1: Write the failing test**

Add direct tests for `mapLegacySystem1ToBehaviorInterpretation` under the new module path and remove adapter-only assertions from the entry orchestrator test file.

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts`

Expected: FAIL because the new adapter module does not exist yet.

### Task 2: Extract the adapter with minimal code motion

**Files:**
- Create: `src/server/behavior-kernel-limited-s1-adapter.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write minimal implementation**

Move the adapter function into the new module, export it, and update limited entry to import it.

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts`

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
git commit -m "refactor(behavior): extract limited entry legacy s1 adapter"
```

# Closure vs Low-Pressure Boundary Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Tighten planner routing so ambiguous soft-contact turns stay on `low_pressure_checkin` instead of being over-closed by `closure`.

**Architecture:** Adjust only the `gentle_closure_signal` predicate in the planner, then verify the same ambiguous case remains `low_pressure_checkin` in planner, limited-entry, and runtime audit surfaces.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the ambiguous boundary case

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing tests**

Add one ambiguous soft-contact case that:

- would currently be vulnerable to `closure`
- should remain `low_pressure_checkin`

Verify this at:

- planner level
- limited-entry level
- runtime audit level

**Step 2: Run tests to verify they fail**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: FAIL because `closure` is still too permissive.

### Task 2: Tighten the closure predicate

**Files:**
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write minimal implementation**

Only adjust the `gentle_closure_signal` rule.

Do not change:

- act builders
- fallback text
- explainability families

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: PASS

### Task 3: Focused verification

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
git commit -m "refactor(behavior): tighten closure low-pressure routing"
```

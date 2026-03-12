# Reassurance Request vs Repair Acknowledgement Boundary Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve planner routing so mild reassurance-seeking turns do not get misrouted to `repair_acknowledgement`, while real repair cases remain on repair.

**Architecture:** Refine the `repair_signal_or_marked_hurt` predicate using existing relationship and interpretation signals, then verify the routing in planner, limited-entry, and runtime audit surfaces. Do not add new acts or new fallback behavior.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the overlapping routing case

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing tests**

Add:

- one reassurance-seeking case that currently risks falling into repair
- one explicit repair-preservation case to ensure repair still wins

Cover this at:

- planner level
- limited-entry level
- runtime wiring level

**Step 2: Run tests to verify they fail**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: FAIL because the repair route is still too permissive.

### Task 2: Implement the narrow decision enrichment

**Files:**
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write minimal implementation**

Adjust only the rule predicates:

- tighten the softer repair windows
- leave reassurance rule and priority ordering intact unless minimally needed

Do not add new state fields, builders, or fallback variants.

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
git commit -m "refactor(behavior): tighten reassurance repair routing"
```

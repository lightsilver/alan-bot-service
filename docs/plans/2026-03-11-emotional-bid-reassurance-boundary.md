# Emotional Bid vs Reassurance Request Boundary Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve planner routing so reassurance-seeking turns no longer get misrouted to `emotional_bid`.

**Architecture:** Narrow `emotional_bid` and slightly enrich `reassurance_request` using existing signal fields rather than introducing new state or new act types. Validate the enriched routing in planner, limited entry, and runtime audit surfaces.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for the overlapping routing case

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing tests**

Add:

- one planner test where a mixed emotional + anxious turn should route to `reassurance_request` rather than `emotional_bid`
- one limited-entry test for the same overlap case
- one runtime wiring test that checks kernel-entry audit fields prefer reassurance

**Step 2: Run tests to verify they fail**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: FAIL because the current decision boundary is still too broad on `emotional_bid`.

### Task 2: Implement the narrow decision enrichment

**Files:**
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write minimal implementation**

Adjust the rule predicates only:

- add an exclusion on `emotional_bid` for clear reassurance-seeking anxiety
- keep `reassurance_request` narrow and below repair/withdrawal

Do not add new state fields or new act types.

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
git commit -m "refactor(behavior): tighten emotional bid reassurance routing"
```

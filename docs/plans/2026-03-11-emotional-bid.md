# Emotional Bid Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a narrow `emotional_bid` act to the limited `user_message` path so moderate emotional presence is no longer flattened into low-pressure contact.

**Architecture:** Extend planner rule resolution and builder coverage with one new act, add minimal limited reply fallback support, and expose the new act through existing kernel-entry audit surfaces with only minimal explainability additions.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for planner and limited reply

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`

**Step 1: Write the failing tests**

Add:

- one planner rule-resolution test where a qualifying `user_message` now expects `emotional_bid`
- one planner plan-construction test for `emotional_bid`
- one limited-reply fallback test for `emotional_bid`

**Step 2: Run tests to verify they fail**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`

Expected: FAIL because `emotional_bid` is not implemented yet.

### Task 2: Add minimal planner and fallback support

**Files:**
- Modify: `src/behavior/planner/index.ts`
- Modify: `src/server/behavior-kernel-limited-reply.ts`
- Modify: `src/behavior/entry-guard-projectors.ts`

**Step 1: Write minimal implementation**

Add:

- `ImplementedActType` support
- one new rule id and builder
- one minimal fallback template/tone variant
- one minimal explainability mapping

Keep the rule narrow and do not expand extra reason families beyond the single new act.

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`

Expected: PASS

### Task 3: Add integration coverage

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write failing integration tests**

Add:

- limited-entry test showing the new act is selected for a qualifying `user_message`
- runtime wiring test showing kernel-entry audit surfaces the new act and summary

**Step 2: Run tests to verify red**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: FAIL until integration paths are updated.

**Step 3: Write minimal implementation**

Only adjust what is needed to let existing orchestration surface the new planner act and audit output.

**Step 4: Run tests to verify green**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: PASS

### Task 4: Focused verification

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
git commit -m "feat(behavior): add limited emotional bid act"
```

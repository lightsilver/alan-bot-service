# Withdrawal Fatigue Explainability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Distinguish high-rupture withdrawal caused by relationship fatigue from generic high-rupture withdrawal in the limited kernel audit surface without changing act routing or fallback tone.

**Architecture:** Keep `withdrawal_marker` behavior unchanged. Add one decision-basis boolean in the limited decision-basis helper, then project it to a new withdrawal reason family and summary in the entry-guard projectors. Keep reply generation and planner routing unchanged.

**Tech Stack:** TypeScript, Vitest, Alan limited-entry runtime, api-v1 audit surface

---

### Task 1: Add failing tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`
- Modify: `src/behavior/__tests__/entry-guard-projectors.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

- Add one decision-basis helper test for high rupture + cooled momentum + no boundary spike
- Add one projector test for the new withdrawal reason family and summary
- Add one runtime integration assertion on the existing `high_rupture_withdrawal` path
- Add api-v1 contract coverage for the new decision-basis boolean

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the fatigue-specific withdrawal field and projector branch do not exist yet

### Task 2: Implement minimal explainability split

**Files:**
- Modify: `src/server/behavior-kernel-limited-decision-basis.ts`
- Modify: `src/behavior/entry-guard-projectors.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Add minimal implementation**

- Add `relationship_fatigue_withdrawal`
- Add `withdrawal_relationship_fatigue`
- Add the new summary for the fatigue case

**Step 2: Run targeted tests**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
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

- Confirm focused regression remains green
- Confirm `tsc --noEmit` exits `0`

# Open Question Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a minimal limited-path `open_question` act that only cuts a narrow curiosity/asking subset out of `low_pressure_checkin` for `user_message + soft_approach`.

**Architecture:** Keep the existing act-routing table and limited entry flow intact. Add one narrow rule, one plan builder, matching limited reply fallback support, and focused tests covering positive and negative selection.

**Tech Stack:** TypeScript, Vitest, Alan behavior planner and limited entry/reply runtime

---

### Task 1: Planner and limited-entry red tests

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`

**Step 1: Write the failing tests**

Add:
- one planner case where `open_question` should win over `low_pressure_checkin`
- one planner case where an ambiguous soft contact should stay on `low_pressure_checkin`
- one limited-entry case that routes to `open_question`

**Step 2: Run test to verify it fails**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts`

Expected: FAIL because `open_question` is not implemented in the limited path yet.

### Task 2: Minimal implementation

**Files:**
- Modify: `src/behavior/planner/index.ts`
- Modify: `src/behavior/entry-guard-projectors.ts`
- Modify: `src/server/behavior-kernel-limited-reply.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`

**Step 1: Add the smallest implementation**

Implement:
- `ImplementedActType` support for `open_question`
- a narrow rule that only fires for explicit curiosity / follow-up intent inside `user_message + soft_approach`
- a minimal planner blueprint for `open_question`
- limited explainability projector mapping
- limited safe fallback text/variant support

**Step 2: Run focused tests**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`

Expected: PASS

### Task 3: Focused verification

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Add runtime/api coverage only if needed**

Add only the smallest extra regression coverage needed for limited-path audit/runtime behavior.

**Step 2: Run full focused verification**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`

Run: `npm run typecheck`

Expected: PASS

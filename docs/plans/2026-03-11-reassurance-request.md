# Reassurance Request Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a narrow `reassurance_request` act to the limited `user_message` path so mild reassurance-seeking turns no longer collapse into softer generic contact acts.

**Architecture:** Extend the planner with one additional narrow rule and builder, add minimal limited reply fallback support, and surface the new act through existing kernel-entry audit paths without expanding the broader explainability taxonomy.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add red tests for planner and limited reply

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`

**Step 1: Write the failing tests**

Add:

- one planner rule-resolution test expecting `reassurance_request`
- one planner plan-construction test for `reassurance_request`
- one limited-reply fallback test for `reassurance_request`

**Step 2: Run tests to verify they fail**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`

Expected: FAIL because `reassurance_request` is not implemented yet.

### Task 2: Add minimal planner and limited fallback support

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

Keep the new rule below repair and withdrawal routes.

**Step 2: Run targeted tests to verify green**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`

Expected: PASS

### Task 3: Add integration coverage

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write failing integration tests**

Add:

- one limited-entry test expecting `reassurance_request`
- one runtime wiring test expecting kernel-entry audit to surface the new act and summary

**Step 2: Run tests to verify red**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`

Expected: FAIL until integration paths are updated.

**Step 3: Write minimal implementation**

Only adjust what is needed for existing orchestration and audit surfaces to expose the new act.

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
git commit -m "feat(behavior): add limited reassurance request act"
```

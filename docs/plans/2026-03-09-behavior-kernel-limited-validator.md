# Behavior Kernel Limited Validator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move `limited` reply enforcement from regex-style post-processing toward a validator-first planner/S2 contract with a tiny safe fallback.

**Architecture:** Keep the current `limited` rollout scope (`user_message` only, no high-risk side effects), but replace aggressive text surgery with `validateS2Output(plan, reply)` and a small fallback renderer for invalid replies. Preserve current state/await commit discipline.

**Tech Stack:** TypeScript, Vitest, existing Alan planner + S2 validator + engine trace/debug surfaces

---

### Task 1: Add failing passthrough/fallback tests

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**
- Add a test where a limited-mode reply already satisfies planner constraints and must pass through unchanged.
- Add a test where a limited-mode reply violates question/ending/budget constraints and must switch to safe fallback instead of punctuation surgery.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL on new limited enforcement expectations.

**Step 3: Write minimal implementation**
- Add a helper that validates the reply and selects passthrough vs fallback.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 2: Add limited fallback helper

**Files:**
- Create: `src/server/behavior-kernel-limited-reply.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**
- Add expectations that fallback output respects reply length and ending shape without adding questions.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL

**Step 3: Write minimal implementation**
- Implement a tiny renderer using planner fields only.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 3: Wire validator-first enforcement into engine

**Files:**
- Modify: `src/server/engine.ts`
- Modify: `src/coordinator/types.ts` (if a new audit field is surfaced)
- Modify: `src/storage/traces.ts` (if trace payload changes)

**Step 1: Write the failing test**
- Add test coverage for `validated_passthrough` vs `safe_fallback` audit surface.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: FAIL

**Step 3: Write minimal implementation**
- Replace direct callsites of aggressive text-surgery with validator-first enforcement.
- Preserve delivery-mode mapping and existing limited await commit discipline.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: PASS

### Task 4: Verify trace/debug surfaces

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Modify: `src/storage/traces.ts` (if needed)

**Step 1: Write the failing test**
- Add trace/detail or export coverage for limited enforcement outcome.

**Step 2: Run test to verify it fails**
Run: `npm test -- src/__tests__/api-v1-routes.test.ts`
Expected: FAIL

**Step 3: Write minimal implementation**
- Surface the limited enforcement outcome in trace/debug payloads.

**Step 4: Run test to verify it passes**
Run: `npm test -- src/__tests__/api-v1-routes.test.ts`
Expected: PASS

### Task 5: Full focused verification

**Files:**
- Verify only

**Step 1: Run focused suite**
Run: `npm test -- src/behavior/__tests__/entry-guard.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: PASS

**Step 2: Run typecheck**
Run: `npm run typecheck`
Expected: PASS

**Step 3: Review diff**
Run: `git diff -- src/server/engine.ts src/server/behavior-kernel-limited-entry.ts src/server/behavior-kernel-limited-reply.ts src/storage/traces.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: only this slice's limited validator changes

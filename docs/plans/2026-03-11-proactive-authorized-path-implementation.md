# Proactive Authorized Path Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add limited-only `proactive_authorized` support to the behavior kernel with stricter admission, proactive-safe planner constraints, and drop-on-failure execution semantics.

**Architecture:** Keep proactive explicit rather than reusing the `user_message` limited path. Admission stays in the entry guard, planning stays planner-first with a proactive act allowlist, and execution uses a dedicated proactive runner plus the existing limited S2 primitives without template fallback.

**Tech Stack:** TypeScript, Vitest, existing behavior-kernel planner/entry/S2 modules

---

### Task 1: Entry Guard Proactive Admission

**Files:**
- Modify: `src/behavior/__tests__/entry-guard.test.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Write the failing test**

Add tests that expect:

- `proactive_authorized` is admitted in `limited` mode when proactive-specific checks pass
- `proactive_authorized` is rejected when proactive authorization detail is missing
- proactive rejections expose detail in a proactive audit subobject while keeping stable top-level reject reasons

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: FAIL because proactive is still rejected as `unsupported_trigger` and no proactive audit detail exists.

**Step 3: Write minimal implementation**

Update `src/behavior/entry-guard.ts` to:

- accept optional proactive admission detail input
- admit `proactive_authorized` only in `limited`
- reject proactive `full` admission
- populate a proactive audit subobject without expanding the reject-reason enum unnecessarily

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: PASS

### Task 2: Planner Proactive Routing And Constraints

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write the failing test**

Add tests that expect:

- proactive routing is distinct from generic soft-approach routing
- proactive act allowlist only permits `low_pressure_checkin` and `retelling_update`
- proactive normalization disallows `burst_candidate` and long replies
- proactive await-contract urgency stays low

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: FAIL because proactive is still merged into `proactive_or_soft_approach` and there is no explicit allowlist/normalization seam.

**Step 3: Write minimal implementation**

Update `src/behavior/planner/index.ts` to:

- split proactive routing from generic soft-approach fallback
- add proactive act allowlist enforcement helpers
- add proactive normalization helpers for delivery style, reply length, and await-contract urgency

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: PASS

### Task 3: Proactive Limited Entry Runner

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`
- Modify: `src/server/behavior-kernel-limited-decision-basis.ts`

**Step 1: Write the failing test**

Add tests that expect a new proactive limited runner to:

- avoid user-turn ingestion
- leave `last_user_message_at` unchanged
- leave `turn_count` unchanged
- still run Time Sync and planner
- allow `retelling_update` from pending hooks

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-entry.test.ts`
Expected: FAIL because no proactive runner exists.

**Step 3: Write minimal implementation**

Update `src/server/behavior-kernel-limited-entry.ts` to add a dedicated proactive runner that:

- loads state
- runs Time Sync
- loads retelling hook
- consumes proactive interpretation input directly
- applies proactive allowlist enforcement
- records hook consumption only when the plan says so

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-entry.test.ts`
Expected: PASS

### Task 4: Proactive No-Fallback Enforcement

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts`
- Modify: `src/server/behavior-kernel-limited-reply.ts`
- Modify: `src/server/behavior-kernel-limited-s2-execution.ts`

**Step 1: Write the failing test**

Add tests that expect proactive limited execution to:

- still use live S2 when eligible
- drop instead of template-fallback on transport/validation/content-frame/semantic-risk failures
- expose proactive drop/audit status distinctly from reactive fallback

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`
Expected: FAIL because enforcement currently always falls back to a safe template.

**Step 3: Write minimal implementation**

Update proactive execution/enforcement to:

- reuse the existing limited S2 call path
- branch terminal proactive failure into drop-and-audit semantics
- keep user-message fallback behavior unchanged

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts`
Expected: PASS

### Task 5: Engine Wiring For Proactive Limited Mode

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/storage/pg/clawti-engine.ts`

**Step 1: Write the failing test**

Add tests that expect engine orchestration to:

- admit `proactive_authorized` into limited mode
- call the proactive limited runner instead of the user-message runner
- commit delivery state only on successful send
- drop cleanly without fake reply on proactive failure

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because engine wiring still only handles `user_message` limited mode.

**Step 3: Write minimal implementation**

Update engine orchestrators to:

- pass proactive admission detail into the entry guard
- dispatch proactive limited runs explicitly
- avoid delivery commit on dropped proactive sends
- record proactive audit detail on traces/results

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 6: Broader Verification

**Files:**
- Modify: none

**Step 1: Run focused suites**

Run:

```bash
npx vitest run src/behavior/__tests__/entry-guard.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: PASS

**Step 2: Run release gate if the touched surfaces are stable enough**

Run:

```bash
npm run verify:soulvai2:release-gate
```

Expected: PASS

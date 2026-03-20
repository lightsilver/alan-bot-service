# Direct Message Trigger Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Harden `direct_message` as a first-class limited-path trigger with the same admission, planning, and failure posture as `user_message`.

**Architecture:** Reuse the current reactive limited-path stack instead of inventing a direct-message-specific pipeline. The work is mainly parity hardening: entry guard admission, planner trigger checks, local-engine routing, and regression tests proving `direct_message` is no longer a half-supported trigger.

**Tech Stack:** TypeScript, Vitest, existing behavior-kernel entry/planner/engine modules

---

### Task 1: Entry Guard Direct Message Admission

**Files:**
- Modify: `src/behavior/__tests__/entry-guard.test.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Write the failing test**

Add a test asserting `direct_message` is admitted in limited mode under the same readiness guarantees as `user_message`.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: FAIL because `direct_message` is still rejected as unsupported.

**Step 3: Write minimal implementation**

Update `decideBehaviorKernelEntry()` so `direct_message` shares the reactive limited-path admission branch.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: PASS

### Task 2: Planner Trigger Parity

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write the failing test**

Add tests showing `direct_message` can route into newer soft acts such as:

- `emotional_bid`
- `reassurance_request`
- `open_question`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: FAIL because several act rules are still gated on `trigger === 'user_message'`.

**Step 3: Write minimal implementation**

Introduce a shared user-facing trigger helper or equivalent `trigger !== 'proactive_authorized'` checks so `direct_message` follows the same act-resolution rules as `user_message`.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: PASS

### Task 3: Limited Entry Runner Coverage

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`

**Step 1: Write the failing test**

Add a runner-level test showing `runBehaviorKernelLimitedEntry()` accepts a `direct_message` event and produces a normal limited plan/rule.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-entry.test.ts`
Expected: FAIL if planner parity is still incomplete or the runner behaves differently.

**Step 3: Write minimal implementation**

No dedicated runner changes should be needed beyond planner parity unless a test reveals a direct-message-specific gap.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/behavior-kernel-limited-entry.test.ts`
Expected: PASS

### Task 4: Local Engine Direct Message Routing

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/server/engine.ts`

**Step 1: Write the failing test**

Add a local-engine test proving:

- `direct_message` enters limited mode
- same domain resolution and `kernel_entry` audit appear
- same reactive fallback semantics apply

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the local engine limited branch currently only includes `user_message`.

**Step 3: Write minimal implementation**

Update `engine.ts` so `direct_message` shares the existing reactive limited-path branch.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 5: PG Entry Point Regression Confirmation

**Files:**
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write the failing test**

Add a PG adapter test showing `direct_message` limited-path routing is explicitly covered and audited.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: FAIL if the explicit test expectation is not yet wired.

**Step 3: Write minimal implementation**

PG adapter may already be functionally wired; if so, only test coverage needs to be updated.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: PASS

### Task 6: Focused Verification

**Files:**
- Modify: none

**Step 1: Run focused suites**

Run:

```bash
npx vitest run src/behavior/__tests__/entry-guard.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
```

Expected: PASS

**Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS

# S2 Execution Integration Step 1 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add planner-first limited S2 execution for `low_pressure_checkin` and `task_confirmation`, with hard-constraint prompt translation, fallback safety nets, and observability.

**Architecture:** Keep the current limited planner as the only behavior authority, add a small limited S2 executor that reuses the existing S2 transport stack, and preserve `enforceLimitedReply()` as the terminal validator and fallback owner. Roll out behind an act allowlist so unsupported acts remain on template fallback.

**Tech Stack:** TypeScript, Vitest, existing coordinator S2 client/queue, planner-driven limited-path runtime

---

### Task 1: Lock Prompt Contract Tests

**Files:**
- Test: `src/behavior/s2-execution/__tests__/prompt.test.ts`
- Modify: `src/behavior/s2-execution/prompt.ts`

**Step 1: Write the failing test**

Add tests that assert `buildS2SystemPrompt()` emits hard-constraint wording for:
- zero-question plans
- no-new-topic plans
- submission ceiling
- accusation ceiling
- ending-shape translation
- explicit “return only final user-visible text”

**Step 2: Run test to verify it fails**

Run: `npm test -- src/behavior/s2-execution/__tests__/prompt.test.ts`
Expected: FAIL because the prompt text does not yet include the new hard-constraint sections.

**Step 3: Write minimal implementation**

Extend `src/behavior/s2-execution/prompt.ts` with explicit Section 9 natural-language translations using hard wording: `You MUST...` and `You MUST NOT...`.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/behavior/s2-execution/__tests__/prompt.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/behavior/s2-execution/prompt.ts src/behavior/s2-execution/__tests__/prompt.test.ts
git commit -m "test: lock limited s2 prompt constraints"
```

### Task 2: Add Limited S2 Executor Tests

**Files:**
- Create: `src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts`
- Create: `src/server/behavior-kernel-limited-s2-execution.ts`

**Step 1: Write the failing test**

Add tests that verify:
- unsupported acts are ineligible for live S2 execution
- allowlisted acts call the provided S2 execution dependency
- successful S2 output is returned with validation metadata
- provider failure returns a failed execution result without throwing

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts`
Expected: FAIL because the executor module does not exist yet.

**Step 3: Write minimal implementation**

Create `src/server/behavior-kernel-limited-s2-execution.ts` with:
- act allowlist for `low_pressure_checkin` and `task_confirmation`
- planner-first prompt assembly
- call-through dependency for S2 execution
- structured result payload for success/failure/eligibility

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/server/behavior-kernel-limited-s2-execution.ts src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts
git commit -m "feat: add limited s2 executor"
```

### Task 3: Lock Limited Reply Enforcement Observability

**Files:**
- Test: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`
- Modify: `src/server/behavior-kernel-limited-reply.ts`

**Step 1: Write the failing test**

Add tests that assert:
- valid generated text passes through with generated-source observability
- invalid generated text falls back with validation errors preserved
- non-eligible acts can still produce fallback-source observability

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-reply.test.ts`
Expected: FAIL because current result fields do not capture the new source/attempt metadata.

**Step 3: Write minimal implementation**

Extend `LimitedReplyEnforcementResult` and `enforceLimitedReply()` to capture:
- attempted live S2 or not
- eligible act or not
- source of final reply
- validation errors

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-reply.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/server/behavior-kernel-limited-reply.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts
git commit -m "test: capture limited s2 observability"
```

### Task 4: Wire Limited S2 Executor Into Runtime Paths

**Files:**
- Modify: `src/server/engine.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Add engine-level tests that verify:
- `low_pressure_checkin` uses generated limited S2 output when valid
- `task_confirmation` uses generated limited S2 output when valid
- invalid generated output falls back
- unsupported acts skip live limited S2 and stay on fallback path
- `kernel_entry` includes the new limited S2 observability fields

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the engine does not yet invoke the limited S2 executor.

**Step 3: Write minimal implementation**

Wire the executor into both limited entrypoints before final enforcement, preserve delivery commit behavior, and patch `kernel_entry` with the new fields.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/server/engine.ts src/storage/pg/clawti-engine.ts src/server/__tests__/engine-behavior-runtime.test.ts
git commit -m "feat: wire limited live s2 execution"
```

### Task 5: Verify Full Targeted Coverage

**Files:**
- Test: existing touched test files

**Step 1: Run targeted tests**

Run:
```bash
npm test -- src/behavior/s2-execution/__tests__/prompt.test.ts
npm test -- src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts
npm test -- src/server/__tests__/behavior-kernel-limited-reply.test.ts
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: PASS

**Step 2: Run broader verification**

Run:
```bash
npm test
npm run typecheck
```

Expected: PASS

**Step 3: Commit**

```bash
git add <touched files>
git commit -m "feat: integrate limited planner-first s2 execution"
```

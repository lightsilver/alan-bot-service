# Behavior Kernel Entry Guard Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a formal entry guard that determines whether an event may enter the new behavior-kernel path using only hard engineering, policy, and state-integrity criteria.

**Architecture:** Introduce a pure `src/behavior/entry-guard.ts` module that returns `accepted`, `entry_mode`, and explicit `reject_reasons`. Then wire it into `engine.run()` as a small admission decision point before any future kernel main-path takeover work expands.

**Tech Stack:** TypeScript, Vitest, existing `AlanEngine.run()`, existing behavior modules, existing trace/debug infrastructure.

---

### Task 1: Add failing entry-guard contract tests

**Files:**
- Create: `src/behavior/__tests__/entry-guard.test.ts`
- Create: `src/behavior/entry-guard.ts`

**Step 1: Write the failing test**

Add tests proving the entry guard:

1. rejects unsupported triggers with `unsupported_trigger`
2. rejects when mode is disabled with `mode_disabled`
3. can admit `user_message` in `full` mode when all hard capability flags are present
4. never takes legacy/ST output quality as an input

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts
```

Expected: FAIL because the module does not exist yet.

**Step 3: Write minimal implementation target**

Freeze the output contract before implementation. Keep the first version small and pure.

**Step 4: Re-run the targeted test**

Run the same command after Task 2 implementation.

Expected: still FAIL until the implementation exists.

**Step 5: Commit**

```bash
git add src/behavior/__tests__/entry-guard.test.ts
git commit -m "test: add failing behavior-kernel entry-guard coverage"
```

### Task 2: Implement the pure entry-guard contract

**Files:**
- Create: `src/behavior/entry-guard.ts`
- Modify: `src/behavior/__tests__/entry-guard.test.ts`

**Step 1: Write the failing test**

Extend the tests so they assert:

1. the decision object always includes `accepted`, `entry_mode`, and `reject_reasons`
2. the allowed reject reasons come from the controlled engineering vocabulary
3. `user_message` and `proactive_authorized` are the only supported triggers in the initial slice

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts
```

Expected: FAIL because the implementation is incomplete.

**Step 3: Write minimal implementation**

Implement a pure function that:

1. accepts trigger + mode + capability flags
2. returns a deterministic decision object
3. uses only hard readiness/safety criteria
4. does not inspect or compare generated reply quality

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/behavior/entry-guard.ts src/behavior/__tests__/entry-guard.test.ts
git commit -m "feat: add behavior-kernel entry-guard contract"
```

### Task 3: Add failing engine admission tests

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

Add tests proving:

1. `engine.run()` records entry-guard audit metadata
2. unsupported triggers produce a rejected entry result
3. supported triggers can still be rejected when hard readiness flags fail

This task should not yet require the new kernel to fully replace the legacy path.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because `engine.run()` does not yet consult the entry guard or expose the new audit metadata.

**Step 3: Write minimal implementation target**

Decide where `engine.run()` should evaluate the guard and where the resulting audit metadata should live in the return payload / trace.

**Step 4: Re-run the targeted test**

Run the same command after Task 4 implementation.

Expected: still FAIL until the wiring is added.

**Step 5: Commit**

```bash
git add src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "test: add failing entry-guard engine admission coverage"
```

### Task 4: Wire entry guard into `engine.run()`

**Files:**
- Modify: `src/server/engine.ts`
- Modify: `src/coordinator/types.ts` (only if a formal audit/result slot is needed)
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

Extend the engine tests so they assert:

1. the guard runs before path admission
2. audit metadata exposes `accepted`, `entry_mode`, and `reject_reasons`
3. unsupported/not-ready events remain outside the kernel path safely

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the admission wiring and audit metadata are not yet implemented.

**Step 3: Write minimal implementation**

Implement only:

1. guard invocation in `engine.run()`
2. minimal audit metadata
3. safe non-admission behavior for unsupported/not-ready paths

Do not broaden trigger support or full kernel main-path replacement in this task.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/server/engine.ts src/coordinator/types.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "feat: wire behavior-kernel entry guard into engine"
```

### Task 5: Run focused verification

**Files:**
- No code changes expected

**Step 1: Run focused verification**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts src/control-plane/__tests__/bootstrap.test.ts src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/compare.test.ts
```

Expected: PASS.

**Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS.

**Step 3: Commit**

```bash
git add -A
git commit -m "feat: add behavior-kernel entry guard"
```

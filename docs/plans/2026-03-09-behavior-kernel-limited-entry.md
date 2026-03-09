# Behavior Kernel Limited Entry Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let `user_message` enter the new behavior kernel in `limited` mode so the engine can begin accumulating long-horizon state and structured behavioral understanding without prematurely enabling higher-risk side effects.

**Architecture:** Keep the existing entry guard as the admission boundary, then add a small kernel-limited execution path for `user_message`. This path should read state, process the event, run planner, and emit audit/debug metadata while leaving higher-risk side effects disabled in the first rollout slice.

**Tech Stack:** TypeScript, Vitest, existing behavior modules (`entry-guard`, `event-processor`, `planner`, `state`), existing engine/debug/api-v1 surfaces.

---

### Task 1: Add failing limited-entry contract tests

**Files:**
- Modify: `src/behavior/__tests__/entry-guard.test.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Write the failing test**

Add tests proving:

1. `user_message` in `canary` mode can return `entry_mode='limited'` when hard guarantees pass
2. `proactive_authorized` remains rejected or not-yet-supported in this slice
3. the decision clearly distinguishes `limited` from `full`

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts
```

Expected: FAIL because the current gate only returns `reject` or `full`.

**Step 3: Write minimal implementation**

Implement the smallest rule change needed for `user_message -> limited` in `canary` mode.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/behavior/__tests__/entry-guard.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/behavior/entry-guard.ts src/behavior/__tests__/entry-guard.test.ts
git commit -m "feat: allow limited entry for user_message"
```

### Task 2: Add failing engine limited-path tests

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/server/engine.ts`

**Step 1: Write the failing test**

Add tests proving:

1. `user_message` in the admitted `limited` mode records capability/audit metadata
2. the limited path reads runtime state and runs kernel-side processing
3. high-risk side effects remain disabled in this slice

Keep the test focused on auditable behavior and safe suppression, not final reply superiority.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: FAIL because `engine.run()` does not yet have a real kernel-limited path.

**Step 3: Write minimal implementation**

Implement a narrow `user_message` limited path that:

1. reads runtime state
2. runs minimal kernel processing
3. records capability/audit metadata
4. explicitly keeps higher-risk side effects off

Do not widen trigger support in this task.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/server/engine.ts src/server/__tests__/engine-behavior-runtime.test.ts
git commit -m "feat: add limited kernel path for user_message"
```

### Task 3: Add failing API/debug visibility tests for limited mode

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/api-v1.ts`

**Step 1: Write the failing test**

Add tests proving:

1. `kernel_entry.entry_mode` can be `limited`
2. limited-mode traces/debug surfaces expose capability suppression clearly enough to explain behavior
3. no public-life side-effect fields are claimed as active in limited mode if they are intentionally off

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because limited-mode capability metadata is not yet surfaced.

**Step 3: Write minimal implementation**

Expose the smallest amount of capability metadata needed to explain limited mode in API/debug surfaces.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/__tests__/api-v1-routes.test.ts src/server/routes/debug.ts src/server/routes/api-v1.ts
git commit -m "feat: expose limited kernel entry debug metadata"
```

### Task 4: Run focused verification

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
git commit -m "feat: add limited behavior-kernel entry for user_message"
```

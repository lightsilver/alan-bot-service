# Soulvai2 Private State Storage Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
>
> **Historical note:** This is the execution checklist captured during rollout. Early tasks still mention interim `clawti.*` table targets; the final landed direct schema is `soulvai2.*`, with the corrected end state documented in `docs/plans/2026-03-11-soulvai2-private-state-storage-redesign.md`.

**Goal:** 把 `soulvai2` 主链的 private/shared/collective 状态正式拆开，完成 user-scoped 存储、数据回填、读写切换和并发粒度下沉，同时不触碰 `/api/v1` 与旧 `/soulvai/*`。

**Architecture:** 保留 shared static state，新增显式 private user state 表和最小化的 collective companion state 表；迁移采用 migration + dual write + backfill + read cutover + cleanup。执行粒度从 `workspace` 下沉到 `(workspace, user)`，共享陪伴感通过异步 collective snapshot 提供，而不是复用私聊态。

**Tech Stack:** TypeScript, Node.js, Hono, PostgreSQL/Supabase, Vitest, existing `migrations/*.sql`, runtime workspace materialization, repo skills `@test-driven-development`, `@systematic-debugging`, `@verification-before-completion`.

---

### Task 1: Add Schema Migration For Private And Collective Tables

**Files:**
- Create: `/Users/lightsilver/workspace/alan-bot-service/migrations/002_soulvai2_private_state_refactor.sql`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/docs/plans/2026-03-11-soulvai2-private-state-storage-redesign.md`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/migration-private-state-schema.test.ts`

**Step 1: Write the failing test**

Add a schema-shape unit test that asserts the migration SQL contains creation statements for:

- `clawti.alan_private_memory_facts`
- `clawti.alan_private_memory_episodes`
- `clawti.alan_private_memory_affective_traces`
- `clawti.alan_private_memory_commitments`
- `clawti.alan_private_fault_state`
- `clawti.alan_goal_user_state`
- `clawti.alan_proactive_user_runtime`
- `clawti.alan_proactive_user_messages`
- `clawti.alan_collective_event_log`
- `clawti.alan_collective_snapshot`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/migration-private-state-schema.test.ts`
Expected: FAIL because `002_soulvai2_private_state_refactor.sql` does not exist yet.

**Step 3: Write minimal implementation**

Create `/Users/lightsilver/workspace/alan-bot-service/migrations/002_soulvai2_private_state_refactor.sql` with:

- new private tables keyed by `(workspace_key, user_id, ...)`
- indexes covering `(workspace_key, user_id, updated_at)` or `(workspace_key, user_id, created_at desc)` as appropriate
- collective tables keyed by `workspace_key`
- no destructive drops

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/migration-private-state-schema.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add migrations/002_soulvai2_private_state_refactor.sql src/storage/pg/__tests__/migration-private-state-schema.test.ts docs/plans/2026-03-11-soulvai2-private-state-storage-redesign.md
git commit -m "feat: add soulvai2 private state migration"
```

### Task 2: Cut Fault State Over To Explicit User Rows

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-faults-pg.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-faults-pg.test.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- private scope reads/writes use `clawti.alan_private_fault_state`
- legacy workspace scope still works for fallback callers
- two users on the same workspace do not share fault state

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/clawti-faults-pg.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: FAIL because the store still treats `workspace_key` as the sole persisted key.

**Step 3: Write minimal implementation**

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-faults-pg.ts` to:

- parse private scope into `(workspaceKey, userId)`
- read/write private scope from `clawti.alan_private_fault_state`
- keep workspace-scoped fallback only for non-private callers

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts` so the private chat path always instantiates the fault store with a private scope.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/clawti-faults-pg.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-faults-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-faults-pg.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
git commit -m "feat: isolate soulvai2 fault state by user"
```

### Task 3: Move Structured Memory To Explicit User-Scoped Tables

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-memory-pg.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/memory-pg.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- private scope structured writes go to `alan_private_memory_facts/episodes/affective_traces/commitments`
- private scope reads no longer depend on synthetic `workspace_key::user:*` persisted rows
- legacy append-only bootstrap still works during transition

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/memory-pg.test.ts`
Expected: FAIL because the store still persists private structured data under a synthetic workspace key.

**Step 3: Write minimal implementation**

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-memory-pg.ts` to:

- parse private scope into `(workspaceKey, userId)`
- load/store structured rows from the explicit private tables
- keep append-only fallback for migration bootstrap only
- keep workspace-scoped behavior for non-private callers

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/memory-pg.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-memory-pg.ts src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/memory-pg.test.ts
git commit -m "feat: move soulvai2 structured memory to user tables"
```

### Task 4: Split Goal State Into User Rows

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/goals-pg.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/goals-pg-user-state.test.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- `alan_goal_user_state` is the canonical private goal store
- old blob state can still hydrate into the new row model
- two users on one workspace read/write independent goal state

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/goals-pg-user-state.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: FAIL because the implementation still relies on workspace-level blob state.

**Step 3: Write minimal implementation**

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/goals-pg.ts` to:

- keep `alan_goal_config` workspace-scoped
- move per-user runtime state into `alan_goal_user_state`
- hydrate legacy `users` blob only during migration fallback

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts` so the private chat path only reads/writes per-user goal state after cutover.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/goals-pg-user-state.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/goals-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/goals-pg-user-state.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
git commit -m "feat: split soulvai2 goals into user rows"
```

### Task 5: Split Proactive Runtime And Messages Into User Rows

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/proactive-pg.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/proactive-pg-user-state.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- proactive policy stays workspace-scoped
- proactive runtime is keyed by `(workspace_key, user_id)`
- proactive messages are keyed by `(workspace_key, user_id)`
- one user’s proactive messages do not appear in another user’s queue

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/proactive-pg-user-state.test.ts`
Expected: FAIL because runtime and message storage are still workspace scoped.

**Step 3: Write minimal implementation**

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/proactive-pg.ts` to:

- keep `alan_proactive_policy` as-is
- move runtime into `alan_proactive_user_runtime`
- move messages into `alan_proactive_user_messages`
- provide legacy read fallback only during migration

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts` so proactive state is loaded with explicit user scope.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/proactive-pg-user-state.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/proactive-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/proactive-pg-user-state.test.ts
git commit -m "feat: split soulvai2 proactive runtime by user"
```

### Task 6: Add Collective Event Log And Snapshot Plumbing

**Files:**
- Create: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/collective-state-pg.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/collective-state-pg.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- collective events can be appended without private raw content leakage
- collective snapshot loads by `workspace_key`
- private chat execution reads only the collective snapshot, not another user’s private state

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/collective-state-pg.test.ts`
Expected: FAIL because the store does not exist yet.

**Step 3: Write minimal implementation**

Create `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/collective-state-pg.ts` with:

- `appendCollectiveEvent(...)`
- `loadCollectiveSnapshot(...)`
- `saveCollectiveSnapshot(...)`

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts` so the chat path can read the latest collective snapshot and write bounded collective events when allowed.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/collective-state-pg.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/collective-state-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/collective-state-pg.test.ts
git commit -m "feat: add soulvai2 collective state store"
```

### Task 7: Change Execution Isolation From Workspace To Workspace+User

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/workspace-serial-queue.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-engine-concurrency.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- two users on the same workspace can execute concurrently through different private execution keys
- one user still serializes their own overlapping requests
- runtime workspace paths isolate by `(workspace, user, request)`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/clawti-engine-concurrency.test.ts`
Expected: FAIL because queueing still happens at the bare workspace level.

**Step 3: Write minimal implementation**

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/workspace-serial-queue.ts` to accept an execution scope key rather than only bare workspace.

Update `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-engine.ts` to:

- derive `executionScopeKey = workspace_key + user_id`
- derive temp workspace path as `(workspace/user/request)`
- use combined advisory-lock hash

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/clawti-engine-concurrency.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/storage/pg/workspace-serial-queue.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
git commit -m "feat: scope soulvai2 execution by workspace and user"
```

### Task 8: Build Backfill And Verification Scripts

**Files:**
- Create: `/Users/lightsilver/workspace/alan-bot-service/scripts/backfill-soulvai2-private-state.ts`
- Create: `/Users/lightsilver/workspace/alan-bot-service/scripts/verify-soulvai2-private-state-cutover.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/package.json`
- Test: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/backfill-soulvai2-private-state.test.ts`

**Step 1: Write the failing test**

Add tests asserting:

- backfill parses synthetic scope keys into `(workspace_key, user_id)`
- backfill skips legacy shared rows that cannot be safely assigned
- verification script reports counts for new private tables and collective snapshot availability

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage/pg/__tests__/backfill-soulvai2-private-state.test.ts`
Expected: FAIL because the scripts do not exist yet.

**Step 3: Write minimal implementation**

Create:

- `/Users/lightsilver/workspace/alan-bot-service/scripts/backfill-soulvai2-private-state.ts`
- `/Users/lightsilver/workspace/alan-bot-service/scripts/verify-soulvai2-private-state-cutover.ts`

Add package commands such as:

- `npm run backfill:soulvai2:private-state`
- `npm run verify:soulvai2:private-state`

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage/pg/__tests__/backfill-soulvai2-private-state.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add scripts/backfill-soulvai2-private-state.ts scripts/verify-soulvai2-private-state-cutover.ts package.json src/storage/pg/__tests__/backfill-soulvai2-private-state.test.ts
git commit -m "feat: add soulvai2 private state backfill tooling"
```

### Task 9: Final Verification, Docs, And Release Gate

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/docs/plans/2026-03-11-soulvai2-private-state-storage-redesign.md`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/docs/DEVELOPMENT-PLAN.md`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/skills/chat-test-code-read/SKILL.md`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/skills/soulvai2-card-profile-bootstrap/SKILL.md`

**Step 1: Write the failing test**

Add or update release-gate tests so they assert:

- latest-14 reviewed cards materialize private state correctly
- no private state is shared across users on one workspace
- collective snapshot exists but does not contain private raw chat payloads

**Step 2: Run test to verify it fails**

Run: `npm run verify:soulvai2:release-gate`
Expected: FAIL until all prior tasks are complete and docs/skills describe the new model.

**Step 3: Write minimal implementation**

Update:

- planning docs to reflect the final migration status
- repo skills so future work treats private/shared/collective as first-class constraints
- release gate to verify the new private-state cutover

**Step 4: Run test to verify it passes**

Run:

```bash
npm run typecheck
npx vitest run src/storage/pg/__tests__/clawti-faults-pg.test.ts src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/goals-pg-user-state.test.ts src/storage/pg/__tests__/proactive-pg-user-state.test.ts src/storage/pg/__tests__/collective-state-pg.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts src/storage/pg/__tests__/backfill-soulvai2-private-state.test.ts
npm run verify:soulvai2:release-gate
```

Expected: PASS

**Step 5: Commit**

```bash
git add docs/plans/2026-03-11-soulvai2-private-state-storage-redesign.md docs/DEVELOPMENT-PLAN.md skills/chat-test-code-read/SKILL.md skills/soulvai2-card-profile-bootstrap/SKILL.md
git commit -m "docs: finalize soulvai2 private state cutover plan"
```

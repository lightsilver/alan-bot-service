# Public-Life / Profile / API Closure Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Create a real new-version vertical slice where the behavior runtime can produce scoped public-life records that immediately flow into `public-profile` and `plaza/read` API surfaces.

**Architecture:** Do not replace the legacy `engine.run()` path in this slice. Add a narrow engine-managed bridge that uses the new behavior runtime state, event processor, planner, and public-life orchestration to create real data, then verify the existing read APIs reflect those records correctly.

**Tech Stack:** TypeScript, Vitest, Hono routes, existing behavior runtime store, existing public-life in-memory store, existing public-profile projection helpers.

---

### Task 1: Add failing bridge-path tests

**Files:**
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Reference: `src/behavior/event-processor/index.ts`
- Reference: `src/behavior/planner/index.ts`
- Reference: `src/public-life/orchestration.ts`

**Step 1: Write the failing test**

Add an engine-level test proving a new bridge method can:

1. load a behavior runtime state for `character + user`
2. process a deterministic behavior event
3. create at least one scoped public-life record when the planner enables an outing/public dispatch path
4. make that record visible to `engine.getPublicProfile({ user_id })` and `engine.getPlazaReadModel({ user_id })`

Add an API contract test proving:

1. an internal trigger call creates scoped public-life data
2. `GET /api/v1/public-profile?user_id=user-a` reflects recent activity
3. `GET /api/v1/plaza/read?user_id=user-a` returns the matching scoped plaza view

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the engine bridge method and/or internal trigger route do not exist yet.

**Step 3: Write minimal implementation targets**

Decide the exact API you are implementing before writing production code. Use one narrow engine method name and one narrow internal route path. Keep them bridge-specific; do not overload `engine.run()`.

**Step 4: Re-run the targeted tests**

Run the same command again after implementation work in Task 2 and Task 3.

Expected: tests still fail until the bridge and route are wired.

**Step 5: Commit**

```bash
git add src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "test: add failing public-life bridge closure coverage"
```

### Task 2: Implement the engine-managed behavior bridge

**Files:**
- Modify: `src/server/engine.ts`
- Create: `src/server/behavior-public-life-bridge.ts`
- Modify: `src/public-life/retelling-consumption.ts`
- Modify: `src/public-life/planner-retelling-flow.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Extend the engine test so it asserts the bridge result includes enough debug summary to prove:

1. which user scope was written
2. whether an outing/public dispatch was materialized
3. whether a pending retelling hook was consumed

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: FAIL because the bridge helper does not yet return the expected summary or does not persist the expected records.

**Step 3: Write minimal implementation**

Implement a helper that:

1. loads or creates `RuntimeState` via `behaviorRuntimeStore`
2. reads at most one pending retelling hook for the same scope
3. calls `processIncomingEvent(...)`
4. saves the updated runtime state with `behaviorRuntimeStore.saveState(...)`
5. calls `planReplyBehavior(...)`
6. when `outing_offer_blueprint.enabled === true`, calls `runOutingOrchestration(...)`
7. when planner bookkeeping says `retelling_hook_consumed === true`, marks the hook consumed in the store
8. returns a small summary object instead of inventing a new giant runtime artifact

Keep the helper narrow and bridge-specific. Do not refactor unrelated engine behavior.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts src/public-life/__tests__/orchestration.test.ts
```

Expected: PASS for the new bridge test and no regression in public-life flow tests.

**Step 5: Commit**

```bash
git add src/server/engine.ts src/server/behavior-public-life-bridge.ts src/public-life/retelling-consumption.ts src/public-life/planner-retelling-flow.ts src/server/__tests__/engine-behavior-runtime.test.ts
git commit -m "feat: add engine-managed behavior public-life bridge"
```

### Task 3: Add an internal trigger route for the bridge

**Files:**
- Modify: `src/server/routes/admin.ts`
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Add an API test for an internal route such as `/admin/behavior/public-life/simulate` (forwarded under an internal/debug-facing `api/v1` path if needed) that:

1. accepts a deterministic scoped request
2. returns a compact bridge summary
3. can be followed by successful reads from `/api/v1/public-profile` and `/api/v1/plaza/read`

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the internal trigger route does not exist.

**Step 3: Write minimal implementation**

Implement only a deterministic internal/admin route. Do not add a public write API in this slice.

The route should:

1. resolve `user_id`
2. call the engine bridge helper
3. return summary fields that help tests and debugging
4. avoid introducing a second persistence path outside the bridge helper

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts
```

Expected: PASS for the new route contract and existing public-profile/plaza read assertions.

**Step 5: Commit**

```bash
git add src/server/routes/admin.ts src/server/routes/api-v1.ts src/__tests__/api-v1-routes.test.ts
git commit -m "feat: expose internal public-life bridge trigger route"
```

### Task 4: Harden read-side projection consistency

**Files:**
- Modify: `src/public-profile/presence-summary.ts`
- Modify: `src/public-profile/shadow-summary.ts`
- Modify: `src/public-profile/__tests__/presence-summary.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

Add cases proving:

1. `public_presence_summary.latest_*` comes from the newest completed scoped dispatch
2. `public_shadow.latest_anchor` matches the same scoped latest completed dispatch
3. another user's dispatches do not leak into either summary

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/public-profile/__tests__/presence-summary.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL if latest-anchor and presence-summary logic diverge or if cross-user leakage exists.

**Step 3: Write minimal implementation**

Keep both summaries derived from the same scoped store-loading semantics. Do not add ad-hoc filtering in routes.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/public-profile/__tests__/presence-summary.test.ts src/__tests__/api-v1-routes.test.ts src/public-life/__tests__/store.test.ts
```

Expected: PASS and no regression in store scoping behavior.

**Step 5: Commit**

```bash
git add src/public-profile/presence-summary.ts src/public-profile/shadow-summary.ts src/public-profile/__tests__/presence-summary.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "fix: align public profile summaries with scoped public-life data"
```

### Task 5: Add control-plane parity contracts for the transitional adapters

**Files:**
- Modify: `src/server/__tests__/engine-control-plane-debug.test.ts`
- Create: `src/control-plane/__tests__/runtime-public-profile-parity.test.ts`
- Reference: `src/control-plane/types.ts`
- Reference: `src/behavior/runtime/workspace-backed-store.ts`
- Reference: `src/public-profile/source.ts`

**Step 1: Write the failing test**

Add tests that assert the following semantic parity still holds even with temporary adapters:

1. `runtime_domain_profile`
2. `relationship_seed`
3. `boundary_profile`
4. package class / external identity exposure rules

The test should compare runtime bootstrap, public-profile bootstrap, and engine debug summaries at the key field level.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-control-plane-debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts
```

Expected: FAIL if parity is not currently asserted or if summaries disagree.

**Step 3: Write minimal implementation**

Prefer tightening helper usage and test coverage over large object-shape rewrites. `RuntimeBootstrapSource` does not need to replace every transitional adapter in this slice.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/server/__tests__/engine-control-plane-debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/control-plane/__tests__/policy-resolution.test.ts
```

Expected: PASS, with parity guaranteed by tests rather than hand-wavy convention.

**Step 5: Commit**

```bash
git add src/server/__tests__/engine-control-plane-debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts
git commit -m "test: add control-plane parity contracts for public-life closure"
```

### Task 6: Verify the whole first-wave slice

**Files:**
- No code changes expected

**Step 1: Run focused verification**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/server/__tests__/engine-control-plane-debug.test.ts src/public-life/__tests__/store.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts src/public-life/__tests__/orchestration.test.ts src/public-profile/__tests__/presence-summary.test.ts src/public-profile/__tests__/generator.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: PASS across the new vertical slice.

**Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS.

**Step 3: Commit**

```bash
git add -A
git commit -m "feat: close public-life profile api first-wave vertical slice"
```

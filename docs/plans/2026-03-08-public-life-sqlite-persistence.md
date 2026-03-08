# Public-Life SQLite Persistence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the in-memory `public-life` truth source with a SQLite-backed implementation while keeping `public-profile` as a projection-only read model.

**Architecture:** Extend the existing `memory.sqlite` schema with explicit `public-life` object tables, implement a SQLite-backed `PublicLifeStore`, then switch `AlanEngine` to use it by default. Preserve the in-memory store for focused unit tests and verify that `public-profile` / `plaza/read` now survive engine restarts.

**Tech Stack:** TypeScript, Vitest, `better-sqlite3`, existing migration runner in `src/storage/database.ts`, existing `PublicLifeStore` interface.

---

### Task 1: Add failing SQLite store contract tests

**Files:**
- Create: `src/public-life/__tests__/sqlite-store.test.ts`
- Reference: `src/public-life/store.ts`
- Reference: `src/public-life/__tests__/store.test.ts`
- Reference: `src/storage/database.ts`

**Step 1: Write the failing test**

Add tests proving a future SQLite-backed store can:

1. save and load offers, instances, placements, and hooks for one scope
2. isolate `character + user` scopes
3. return pending retelling hooks in oldest-first order
4. mark hooks consumed without deleting replay history

Prefer reusing the same fixtures and expectations already used by `src/public-life/__tests__/store.test.ts`.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/public-life/__tests__/sqlite-store.test.ts
```

Expected: FAIL because no SQLite-backed store implementation exists yet.

**Step 3: Write minimal implementation target**

Decide the exact module path and constructor API before writing production code. Keep it behind the existing `PublicLifeStore` contract.

**Step 4: Re-run the targeted test**

Run the same command after Task 2 implementation.

Expected: still FAIL until the SQLite store actually exists and is wired.

**Step 5: Commit**

```bash
git add src/public-life/__tests__/sqlite-store.test.ts
git commit -m "test: add failing sqlite public-life store contract"
```

### Task 2: Add SQLite schema and store implementation

**Files:**
- Modify: `src/storage/database.ts`
- Modify: `src/public-life/store.ts`
- Create: `src/public-life/sqlite-store.ts`
- Test: `src/public-life/__tests__/sqlite-store.test.ts`
- Test: `src/public-life/__tests__/store.test.ts`

**Step 1: Write the failing test**

Extend the SQLite store tests to explicitly assert:

1. placements are scoped by `character_id + user_id`
2. latest pending retelling hook ordering is stable
3. replay history survives `markRetellingHookConsumed(...)`

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/public-life/__tests__/sqlite-store.test.ts src/public-life/__tests__/store.test.ts
```

Expected: FAIL because the SQLite tables/store are not implemented.

**Step 3: Write minimal implementation**

Implement:

1. DB migration statements for:
   - `public_life_offers`
   - `public_life_dispatch_instances`
   - `public_life_plaza_placements`
   - `public_life_retelling_hooks`
2. a SQLite-backed `PublicLifeStore`
3. an explicit in-memory store constructor so tests can choose backend intentionally
4. stable JSON serialization for array fields like `candidate_hubs`

Do not introduce `public-profile` persistence in this task.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/public-life/__tests__/sqlite-store.test.ts src/public-life/__tests__/store.test.ts
```

Expected: PASS for both store backends.

**Step 5: Commit**

```bash
git add src/storage/database.ts src/public-life/store.ts src/public-life/sqlite-store.ts src/public-life/__tests__/sqlite-store.test.ts src/public-life/__tests__/store.test.ts
git commit -m "feat: add sqlite-backed public-life store"
```

### Task 3: Add latest-activity helper tests for persisted data semantics

**Files:**
- Modify: `src/public-profile/__tests__/presence-summary.test.ts`
- Modify: `src/public-profile/__tests__/store.test.ts` 
- Reference: `src/public-profile/latest-public-life.ts`

**Step 1: Write the failing test**

Add tests proving persisted dispatches still obey the shared latest-activity semantics:

1. latest activity uses `completed_at` before `created_at`
2. `public_presence_summary` and `public_shadow.latest_anchor` remain aligned
3. persisted cross-user records do not leak into the projection

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/public-profile/__tests__/presence-summary.test.ts src/public-profile/__tests__/store.test.ts
```

Expected: FAIL if the persisted path is not yet exercised or if helper assumptions drift.

**Step 3: Write minimal implementation**

Only tighten shared latest-activity logic if required by the failing tests. Do not add a persisted public-profile cache.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/public-profile/__tests__/presence-summary.test.ts src/public-profile/__tests__/store.test.ts
```

Expected: PASS with the same semantics across in-memory and persisted data.

**Step 5: Commit**

```bash
git add src/public-profile/__tests__/presence-summary.test.ts src/public-profile/__tests__/store.test.ts src/public-profile/latest-public-life.ts src/public-profile/presence-summary.ts src/public-profile/shadow-summary.ts
git commit -m "test: lock persisted latest-activity projection semantics"
```

### Task 4: Switch engine default wiring to SQLite-backed public-life store

**Files:**
- Modify: `src/server/engine.ts`
- Modify: `src/testkit/engine-factory.ts`
- Modify: `src/testkit/app-factory.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/server/__tests__/engine-control-plane-debug.test.ts`

**Step 1: Write the failing test**

Add a test proving:

1. an engine instance writes `public-life` data through the bridge
2. a fresh engine instance pointed at the same workspace can read it back
3. `getPublicProfile({ user_id })` and `getPlazaReadModel({ user_id })` survive the restart boundary

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: FAIL because the engine still uses the in-memory `public-life` store by default.

**Step 3: Write minimal implementation**

Switch `AlanEngine` to use the SQLite-backed store by default while preserving a way for focused tests to opt into the in-memory backend if needed.

Keep the change narrow:

- no unrelated engine refactors
- no `public-profile` persistence
- no bridge behavior changes unless required for backend abstraction

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/server/__tests__/engine-behavior-runtime.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: PASS, including restart-aware behavior tests.

**Step 5: Commit**

```bash
git add src/server/engine.ts src/testkit/engine-factory.ts src/testkit/app-factory.ts src/server/__tests__/engine-behavior-runtime.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "feat: use sqlite public-life store in engine by default"
```

### Task 5: Add API persistence and replay contract tests

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Modify: `src/public-life/__tests__/plaza-read-from-store.test.ts`
- Modify: `src/public-life/__tests__/planner-retelling-flow.test.ts`
- Modify: `src/public-life/__tests__/persistence-flow.test.ts`

**Step 1: Write the failing test**

Add tests proving:

1. an internal bridge-triggered write survives engine recreation
2. `/api/v1/public-profile?user_id=...` reflects persisted data after recreation
3. `/api/v1/plaza/read?user_id=...` reflects persisted data after recreation
4. pending retelling hooks remain queryable and consumable after recreation

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts src/public-life/__tests__/persistence-flow.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts
```

Expected: FAIL because persistence is not yet fully exercised end-to-end.

**Step 3: Write minimal implementation**

Tighten only the pieces needed for end-to-end persistence behavior:

- engine/store lifecycle
- restart-aware fixtures
- persisted replay ordering

Do not widen API shape or introduce new public write endpoints.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts src/public-life/__tests__/persistence-flow.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts src/public-life/__tests__/plaza-read-from-store.test.ts
```

Expected: PASS with persisted behavior matching in-memory semantics.

**Step 5: Commit**

```bash
git add src/__tests__/api-v1-routes.test.ts src/public-life/__tests__/persistence-flow.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts src/public-life/__tests__/plaza-read-from-store.test.ts
git commit -m "test: verify persisted public-life replay and api contracts"
```

### Task 6: Run second-wave focused verification

**Files:**
- No code changes expected

**Step 1: Run focused verification**

Run:

```bash
npm test -- src/public-life/__tests__/store.test.ts src/public-life/__tests__/sqlite-store.test.ts src/public-life/__tests__/planner-retelling-flow.test.ts src/public-life/__tests__/persistence-flow.test.ts src/public-life/__tests__/plaza-read-from-store.test.ts src/public-profile/__tests__/presence-summary.test.ts src/public-profile/__tests__/generator.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/server/__tests__/engine-control-plane-debug.test.ts src/__tests__/api-v1-routes.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts
```

Expected: PASS for the second-wave persistence slice.

**Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS.

**Step 3: Commit**

```bash
git add -A
git commit -m "feat: persist public-life with sqlite-backed store"
```

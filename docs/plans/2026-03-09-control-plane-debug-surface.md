# Control-Plane Debug Surface Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Expose the shared control-plane/bootstrap truth path through stable internal debug routes for runtime, public-profile, and cross-path comparison.

**Architecture:** Add three read-only control-plane debug routes under the existing debug route family, then forward them through `api-v1` debug routes. All routes must consume the existing shared bootstrap flow and expose only minimal summary fields.

**Tech Stack:** TypeScript, Vitest, existing `debug.ts` and `api-v1.ts` route structure, existing engine control-plane debug helpers, shared bootstrap resolver.

---

### Task 1: Add failing runtime/public-profile debug route tests

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Modify: `src/server/__tests__/engine-control-plane-debug.test.ts`
- Reference: `src/server/routes/debug.ts`
- Reference: `src/server/routes/api-v1.ts`

**Step 1: Write the failing test**

Add tests proving the following routes exist and return envelopes:

1. `GET /api/v1/debug/control-plane/runtime?user_id=...&session_id=...&domain_profile=...`
2. `GET /api/v1/debug/control-plane/public-profile`

Assertions should prove:

- `runtime` requires the runtime query params
- `public-profile` returns the public-profile bootstrap summary
- both routes expose only summary fields, not full package/runtime internals

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: FAIL because the new debug routes do not exist yet.

**Step 3: Write minimal implementation target**

Decide the exact route names and return shape before implementation. Keep them under the current debug route family.

**Step 4: Re-run the targeted tests**

Run the same command after Task 2 implementation.

Expected: still FAIL until the route handlers and forwarding are in place.

**Step 5: Commit**

```bash
git add src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "test: add failing control-plane debug route coverage"
```

### Task 2: Implement runtime/public-profile control-plane debug routes

**Files:**
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/server/engine.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`
- Test: `src/server/__tests__/engine-control-plane-debug.test.ts`

**Step 1: Write the failing test**

Extend the tests so they also assert:

1. `runtime` route returns request metadata plus bootstrap summary
2. `public-profile` route returns request metadata plus bootstrap summary
3. both routes round-trip through `api-v1` forwarding unchanged

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: FAIL because the handlers are not yet implemented.

**Step 3: Write minimal implementation**

Implement route handlers in `debug.ts` that:

1. call the existing engine/shared-bootstrap path
2. return a small route-specific `request` block
3. return the existing summary shape as `bootstrap`

Then forward them through `api-v1`.

Do not add UI, and do not expose full package content.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/server/routes/debug.ts src/server/routes/api-v1.ts src/server/engine.ts src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "feat: add runtime and public-profile control-plane debug routes"
```

### Task 3: Add failing compare-route tests

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Create: `src/control-plane/__tests__/compare.test.ts`
- Reference: `src/control-plane/debug.ts`

**Step 1: Write the failing test**

Add tests for:

1. `GET /api/v1/debug/control-plane/compare?user_id=...&session_id=...&domain_profile=...`
2. a pure compare helper that compares runtime/public-profile summaries on the agreed key fields

Assertions should prove:

- identical summaries produce `matches = true`
- field differences produce `matches = false` with readable `differences[]`

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/control-plane/__tests__/compare.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because no compare helper/route exists yet.

**Step 3: Write minimal implementation target**

Keep the compare logic small and pure. It should compare only the agreed key fields.

**Step 4: Re-run the targeted tests**

Run the same command after Task 4 implementation.

Expected: still FAIL until the compare helper and route are implemented.

**Step 5: Commit**

```bash
git add src/control-plane/__tests__/compare.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "test: add failing control-plane compare coverage"
```

### Task 4: Implement compare helper and route

**Files:**
- Modify: `src/control-plane/debug.ts`
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/api-v1.ts`
- Create: `src/control-plane/__tests__/compare.test.ts`
- Modify: `src/control-plane/__tests__/runtime-public-profile-parity.test.ts`

**Step 1: Write the failing test**

Extend the compare tests so they assert the route returns:

- `runtime`
- `public_profile`
- `comparison.matches`
- `comparison.differences`

with only the approved summary fields.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/control-plane/__tests__/compare.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the compare helper/route is incomplete.

**Step 3: Write minimal implementation**

Implement:

1. a pure compare helper in `control-plane/debug.ts`
2. a compare route in `debug.ts`
3. forwarding in `api-v1.ts`

The compare route must call the real runtime/public-profile summary paths and then compare those outputs. It must not independently re-resolve bootstrap state.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/control-plane/__tests__/compare.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/control-plane/debug.ts src/server/routes/debug.ts src/server/routes/api-v1.ts src/control-plane/__tests__/compare.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "feat: add control-plane compare debug surface"
```

### Task 5: Run focused verification

**Files:**
- No code changes expected

**Step 1: Run focused verification**

Run:

```bash
npm test -- src/control-plane/__tests__/types.test.ts src/control-plane/__tests__/package-source.test.ts src/control-plane/__tests__/policy-resolution.test.ts src/control-plane/__tests__/bootstrap.test.ts src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/compare.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/server/__tests__/engine-control-plane-debug.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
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
git commit -m "feat: add formal control-plane debug surface"
```

# Control-Plane Bootstrap Convergence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `RuntimeBootstrapSource` the real shared upstream truth object used by runtime bootstrap, public-profile bootstrap, and control-plane debug summary generation.

**Architecture:** Introduce one shared control-plane bootstrap resolver that produces `ResolvedPackageSource`, `PolicyResolutionOutput`, `ActivationInputSource`, and `RuntimeBootstrapSource` in order. Then migrate runtime, public-profile, and debug paths to consume that shared flow instead of assembling similar upstream objects independently.

**Tech Stack:** TypeScript, Vitest, existing control-plane modules, runtime bootstrap store, public-profile source helpers, engine debug accessors.

---

### Task 1: Add failing resolver convergence tests

**Files:**
- Create: `src/control-plane/__tests__/bootstrap.test.ts`
- Reference: `src/control-plane/types.ts`
- Reference: `src/control-plane/package-source.ts`
- Reference: `src/control-plane/policy-resolution.ts`

**Step 1: Write the failing test**

Add tests proving a shared resolver must:

1. accept a package-source request or equivalent request input
2. produce a resolved package source
3. produce a policy output
4. derive activation inputs from that policy output
5. assemble a `RuntimeBootstrapSource`

Also assert that public-profile request specialization (`creator_twin`, external identity, domain override) still survives this flow.

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/control-plane/__tests__/bootstrap.test.ts
```

Expected: FAIL because the shared bootstrap resolver does not exist yet.

**Step 3: Write minimal implementation target**

Define the exact module and function names before implementation. Prefer a dedicated control-plane bootstrap module rather than hiding this logic inside runtime/public-profile code.

**Step 4: Re-run the targeted test**

Run the same command after Task 2 implementation.

Expected: still FAIL until the resolver is implemented.

**Step 5: Commit**

```bash
git add src/control-plane/__tests__/bootstrap.test.ts
git commit -m "test: add failing control-plane bootstrap convergence coverage"
```

### Task 2: Implement shared bootstrap resolver

**Files:**
- Create: `src/control-plane/bootstrap.ts`
- Modify: `src/control-plane/types.ts`
- Modify: `src/control-plane/package-source.ts`
- Modify: `src/control-plane/policy-resolution.ts`
- Test: `src/control-plane/__tests__/bootstrap.test.ts`

**Step 1: Write the failing test**

Extend the bootstrap tests so they also assert:

1. request-level specialization is preserved
2. activation inputs come from policy output rather than ad-hoc defaults
3. the assembled `RuntimeBootstrapSource` is structurally reusable by downstream consumers

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/control-plane/__tests__/bootstrap.test.ts src/control-plane/__tests__/types.test.ts src/control-plane/__tests__/package-source.test.ts src/control-plane/__tests__/policy-resolution.test.ts
```

Expected: FAIL because the new bootstrap module and/or shared flow are still missing.

**Step 3: Write minimal implementation**

Implement the smallest shared resolver that:

1. resolves package source
2. resolves policy output
3. derives activation inputs from policy output
4. returns `RuntimeBootstrapSource`

Do not migrate runtime/public-profile/debug consumers yet in this task.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/control-plane/__tests__/bootstrap.test.ts src/control-plane/__tests__/types.test.ts src/control-plane/__tests__/package-source.test.ts src/control-plane/__tests__/policy-resolution.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/control-plane/bootstrap.ts src/control-plane/types.ts src/control-plane/package-source.ts src/control-plane/policy-resolution.ts src/control-plane/__tests__/bootstrap.test.ts
git commit -m "feat: add shared control-plane bootstrap resolver"
```

### Task 3: Migrate runtime bootstrap to consume shared resolver

**Files:**
- Modify: `src/behavior/runtime/workspace-backed-store.ts`
- Modify: `src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Add tests proving the runtime bootstrap path now consumes the shared bootstrap resolver rather than assembling source/policy/activation pieces inline.

Specifically assert:

1. the runtime path still honors overrides for package source and policy output
2. `RuntimeBootstrapSource` is the upstream shared object consumed before package compilation
3. existing runtime behavior remains unchanged

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: FAIL because the runtime path still uses the transitional wrapper directly.

**Step 3: Write minimal implementation**

Refactor runtime bootstrap so the shared control-plane bootstrap resolver runs first, then downstream package/activation artifacts are derived from it.

Keep behavior-store semantics unchanged.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/behavior/runtime/workspace-backed-store.ts src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts src/server/__tests__/engine-behavior-runtime.test.ts
git commit -m "refactor: route runtime bootstrap through shared control-plane resolver"
```

### Task 4: Migrate public-profile source path to consume shared resolver

**Files:**
- Modify: `src/public-profile/source.ts`
- Modify: `src/public-profile/__tests__/source.test.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

Add tests proving the public-profile path:

1. still supports creator-twin request specialization
2. now consumes the same shared bootstrap resolver family as runtime bootstrap
3. does not bypass the shared upstream truth flow through engine-local assembly

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/public-profile/__tests__/source.test.ts src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: FAIL because public-profile still uses its own direct source assembly path.

**Step 3: Write minimal implementation**

Refactor `public-profile/source.ts` and engine public-profile bootstrap wiring so the path creates a request specialization, then resolves through the shared bootstrap resolver.

Do not change outward API behavior.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/public-profile/__tests__/source.test.ts src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/public-profile/source.ts src/public-profile/__tests__/source.test.ts src/server/engine.ts src/__tests__/api-v1-routes.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "refactor: route public-profile bootstrap through shared control-plane resolver"
```

### Task 5: Migrate debug summary generation to the shared object flow

**Files:**
- Modify: `src/control-plane/debug.ts`
- Modify: `src/control-plane/__tests__/debug.test.ts`
- Modify: `src/control-plane/__tests__/runtime-public-profile-parity.test.ts`
- Modify: `src/server/__tests__/engine-control-plane-debug.test.ts`

**Step 1: Write the failing test**

Add tests proving debug summary generation now consumes the same resolved bootstrap artifacts as runtime/public-profile paths.

Specifically assert that:

1. the package-source section comes from the shared bootstrap flow
2. the policy-resolution section comes from the same resolved object
3. activation readiness is paired with that same path result

**Step 2: Run test to verify it fails**

Run:

```bash
npm test -- src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: FAIL if debug summary still accepts path-local pieces rather than a shared resolved flow.

**Step 3: Write minimal implementation**

Refactor debug summary generation to be downstream-only over the shared bootstrap result plus activation readiness. Do not widen public/internal route surfaces in this task.

**Step 4: Run test to verify it passes**

Run:

```bash
npm test -- src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/control-plane/debug.ts src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "refactor: make debug summaries consume shared bootstrap flow"
```

### Task 6: Backfill docs and run third-wave focused verification

**Files:**
- Modify: `docs/debug/specs/alan-behavior-engine-dev-spec.md`
- Modify: `/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/docs/debug/decisions.md`
- No code changes expected after verification

**Step 1: Backfill docs**

Document that:

1. `RuntimeBootstrapSource` is now the preferred shared upstream bootstrap object
2. runtime/public-profile/debug consume the same control-plane bootstrap flow
3. request-level specialization remains allowed, but resolution-level divergence is not

**Step 2: Run focused verification**

Run:

```bash
npm test -- src/control-plane/__tests__/types.test.ts src/control-plane/__tests__/package-source.test.ts src/control-plane/__tests__/policy-resolution.test.ts src/control-plane/__tests__/bootstrap.test.ts src/control-plane/__tests__/debug.test.ts src/control-plane/__tests__/runtime-public-profile-parity.test.ts src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts src/public-profile/__tests__/source.test.ts src/server/__tests__/engine-control-plane-debug.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: PASS.

**Step 3: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS.

**Step 4: Commit**

```bash
git add -A
git commit -m "refactor: converge runtime profile and debug on shared bootstrap source"
```

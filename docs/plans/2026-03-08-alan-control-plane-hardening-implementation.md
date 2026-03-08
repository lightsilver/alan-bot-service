# Alan Control Plane Hardening Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turn Alan's current partial package / activation / profile source wiring into a stable, reusable control plane that all runtime, public-profile, and future product surfaces can depend on.

**Architecture:** Introduce a formal control-plane layer above the behavior kernel. This layer owns package source resolution, policy-resolution outputs, activation inputs, and canonical bootstrap entrypoints. Existing runtime/bootstrap/public-profile code should stop constructing ad-hoc package inputs inside engine wiring and instead consume a single control-plane API. Keep the current kernel intact; harden and converge the upstream truth-source path first.

**Tech Stack:** TypeScript, Vitest, existing AlanEngine/runtime wiring, canonical package compiler, activation helpers, public-profile read-side, in-memory stores.

---

### Task 1: Freeze control-plane vocabulary in tests

**Files:**
- Create: `src/control-plane/__tests__/types.test.ts`
- Create: `src/control-plane/types.ts`

**Step 1: Write the failing test**

Define tests for the minimum control-plane objects:
- `PackageSourceRequest`
- `ResolvedPackageSource`
- `PolicyResolutionOutput`
- `ActivationInputSource`
- `RuntimeBootstrapSource`

Assertions should prove:
- package source resolution is separate from runtime bootstrap
- policy output is distinct from activation output
- runtime bootstrap consumes only a post-resolution object

**Step 2: Run test to verify it fails**

Run: `npm test -- src/control-plane/__tests__/types.test.ts`
Expected: FAIL because `src/control-plane/types.ts` does not exist.

**Step 3: Write minimal implementation**

Create `src/control-plane/types.ts` with the minimum interfaces and controlled vocab required by the test.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/control-plane/__tests__/types.test.ts`
Expected: PASS

---

### Task 2: Introduce package source resolver

**Files:**
- Create: `src/control-plane/package-source.ts`
- Create: `src/control-plane/__tests__/package-source.test.ts`
- Modify: `src/public-profile/source.ts`

**Step 1: Write the failing test**

Add tests that require a formal resolver to produce package source input for:
- standard character runtime bootstrap
- creator-twin public-profile reads

Assertions should prove:
- creator-twin path can carry external identity and creator package class
- standard path does not accidentally inherit creator-twin overlay
- `public-profile/source.ts` becomes a thin specialization or adapter, not the root truth

**Step 2: Run test to verify it fails**

Run: `npm test -- src/control-plane/__tests__/package-source.test.ts`
Expected: FAIL because `package-source.ts` does not exist.

**Step 3: Write minimal implementation**

Implement `resolvePackageSource(...)` returning formal package source objects.
Refactor `src/public-profile/source.ts` to delegate to this resolver.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/control-plane/__tests__/package-source.test.ts src/public-profile/__tests__/source.test.ts`
Expected: PASS

---

### Task 3: Introduce policy-resolution output object

**Files:**
- Create: `src/control-plane/policy-resolution.ts`
- Create: `src/control-plane/__tests__/policy-resolution.test.ts`
- Modify: `src/character-compilation/activation-inputs.ts`

**Step 1: Write the failing test**

Add tests that require:
- `resolvePolicyOutput(...)` to return a stable object containing at minimum:
  - `relationship_seed`
  - `boundary_profile`
  - `runtime_domain_profile`
  - any policy warnings/flags needed by activation
- activation input resolution must come from this output rather than free-floating defaults

**Step 2: Run test to verify it fails**

Run: `npm test -- src/control-plane/__tests__/policy-resolution.test.ts`
Expected: FAIL because `policy-resolution.ts` does not exist.

**Step 3: Write minimal implementation**

Implement a minimal policy-output resolver and update `activation-inputs.ts` so it can derive activation inputs from the new policy object.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/control-plane/__tests__/policy-resolution.test.ts`
Expected: PASS

---

### Task 4: Converge runtime bootstrap onto control-plane outputs

**Files:**
- Modify: `src/behavior/runtime/workspace-backed-store.ts`
- Modify: `src/behavior/state/bootstrap-from-package.ts`
- Create: `src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts`

**Step 1: Write the failing test**

Add tests that require:
- workspace-backed runtime bootstrap to consume resolved package source + policy-resolution output + activation output in order
- runtime bootstrap no longer directly fabricates key inputs from ad-hoc defaults inside the wiring layer

**Step 2: Run test to verify it fails**

Run: `npm test -- src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts`
Expected: FAIL because current runtime wiring still shortcuts some inputs.

**Step 3: Write minimal implementation**

Refactor the runtime wiring so the control-plane objects are created first, then passed into package compile / activation / bootstrap.
Keep behavior-store semantics unchanged.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts`
Expected: PASS

---

### Task 5: Converge public-profile real path onto control-plane outputs

**Files:**
- Modify: `src/server/engine.ts`
- Create: `src/public-profile/__tests__/engine-source-convergence.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

Add tests that require:
- `AlanEngine.getPublicProfile()` to use the same control-plane package source logic as the rest of the system
- creator-twin public-profile real path to derive package class/domain/overlay from formal source resolution, not ad-hoc engine assembly

**Step 2: Run test to verify it fails**

Run: `npm test -- src/public-profile/__tests__/engine-source-convergence.test.ts`
Expected: FAIL if engine still bypasses the control-plane objects.

**Step 3: Write minimal implementation**

Refactor engine public-profile wiring to consume the new control-plane resolver.
Do not change the outward API shape.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/public-profile/__tests__/engine-source-convergence.test.ts src/__tests__/api-v1-routes.test.ts`
Expected: PASS

---

### Task 6: Add control-plane debug/introspection surface

**Files:**
- Create: `src/control-plane/debug.ts`
- Create: `src/control-plane/__tests__/debug.test.ts`
- Modify: `src/server/engine.ts`

**Step 1: Write the failing test**

Add tests that require a debug/introspection helper to expose:
- resolved package source summary
- policy-resolution summary
- activation readiness summary
for a given runtime bootstrap request

**Step 2: Run test to verify it fails**

Run: `npm test -- src/control-plane/__tests__/debug.test.ts`
Expected: FAIL because no control-plane debug helper exists.

**Step 3: Write minimal implementation**

Implement a small, read-only control-plane debug helper. Keep it internal/test-facing in this phase.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/control-plane/__tests__/debug.test.ts`
Expected: PASS

---

### Task 7: Backfill mainline docs

**Files:**
- Modify: `docs/debug/specs/alan-behavior-engine-dev-spec.md`
- Modify: `docs/debug/decisions.md`
- Modify: `docs/debug/prd/prd-alan-debug-remediation-v1.md`

**Step 1: Update spec**

Document the new control-plane objects and the rule that runtime/public-profile wiring should consume them rather than assembling ad-hoc package inputs inside engine wiring.

**Step 2: Update decisions**

Add one concise decision explaining that package source resolution, policy resolution, activation inputs, and bootstrap are now converged under a formal control-plane layer.

**Step 3: Update PRD**

Add one short product/engineering consideration stating that control-plane hardening is required so new product surfaces do not bypass canonical truth-source resolution.

---

### Task 8: Final verification

**Files:**
- No code changes expected

**Step 1: Run targeted suites**

Run:
- `npm test -- src/control-plane/__tests__/types.test.ts`
- `npm test -- src/control-plane/__tests__/package-source.test.ts`
- `npm test -- src/control-plane/__tests__/policy-resolution.test.ts`
- `npm test -- src/behavior/runtime/__tests__/workspace-backed-store-control-plane.test.ts`
- `npm test -- src/public-profile/__tests__/engine-source-convergence.test.ts`
- `npm test -- src/__tests__/api-v1-routes.test.ts`

Expected: PASS

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Summarize checkpoint**

Summarize:
- what now uses the formal control plane
- what still remains `Expected future work`

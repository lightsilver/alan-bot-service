# Kernel Product Convergence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make the `soulvai2` product path obey the Alan behavior-engine contract, starting with first-class domain policy input and then closing adapter/kernel parity gaps.

**Architecture:** Keep `Alan behavior engine` as the shared kernel, keep `ClawtiEngine`/`SoulvaiEngine` as product adapters, and move the `soulvai2` chat path from hard-coded defaults toward explicit domain-policy binding and shared bootstrap/trace semantics. P0 fixes the domain-policy bug, P1 closes product-path/kernel parity gaps, and P2 shrinks fallback-only surfaces around the product adapter path.

**Tech Stack:** TypeScript, Hono, Vitest, PostgreSQL, file-backed runtime workspace cache, Alan behavior-kernel/control-plane modules

---

### Task 1: Lock P0 Domain Policy Bug With Failing Tests

**Files:**
- Modify: `src/server/routes/__tests__/soulvai2.test.ts`
- Reference: `src/server/routes/shared/pg-chat-routes.ts`

**Step 1: Write the failing tests**

Add tests that assert:
- `/soulvai2/chat` forwards explicit `domain_profile`
- `/soulvai2/chat/stream` forwards explicit `domain_profile`

**Step 2: Run tests to verify they fail**

Run:

```bash
npx vitest run src/server/routes/__tests__/soulvai2.test.ts
```

Expected:
- failures showing `domainProfile: 'companion_safe'` is still hard-coded or request body ignores explicit domain input

**Step 3: Commit the failing-test state only if needed**

Do not commit red state unless pausing. Normally continue immediately to implementation.

### Task 2: Implement P0 Domain Policy Input For Product Chat Paths

**Files:**
- Modify: `src/server/routes/shared/pg-chat-routes.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/routes/shared/pg-chat-routes.ts`
- Reference: `src/control-plane/types.ts`
- Reference: `src/control-plane/bootstrap.ts`
- Reference: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

**Step 1: Add request contract support**

Extend request types so these routes can accept trusted `domain_profile` input:
- `/soulvai2/chat`
- `/soulvai2/chat/stream`

**Step 2: Centralize domain-profile resolution**

Create a small resolver function in route-layer code with clear precedence:

```text
explicit trusted request field
-> future product/character binding
-> documented temporary fallback companion_safe
```

Rules:
- never infer from user message content
- validate/trim string
- keep fallback explicit and visible

**Step 3: Thread effective domain into engine calls**

Update route calls so the resolved domain value is passed into `ClawtiEngine.run(...)` and other PG-scope adapter calls rather than the hard-coded `'companion_safe'`.

**Step 4: Keep engine-side fallback defensive, not primary**

Leave defensive fallback in `ClawtiEngine` only as a guard rail while route layer becomes authoritative.

**Step 5: Run tests to verify green**

Run:

```bash
npx vitest run src/server/routes/__tests__/soulvai2.test.ts
```

Expected:
- all new domain-profile propagation tests pass

**Step 6: Commit**

```bash
git add \
  src/server/routes/shared/pg-chat-routes.ts \
  src/storage/pg/clawti-engine.ts \
  src/server/routes/__tests__/soulvai2.test.ts
git commit -m "fix: bind domain policy on product chat paths"
```

### Task 3: Audit Remaining Flow Bugs After P0

**Files:**
- Modify: `docs/DEVELOPMENT-PLAN.md`
- Reference: `src/storage/pg/clawti-engine.ts`
- Reference: `src/storage/pg/soulvai-engine.ts`

**Step 1: Re-check the three current gaps**

Confirm status of:
- `public-life bridge` not in normal chat path
- legacy `/soulvai/*` reduced-contract adapter
- remaining fallback-only surfaces around the product adapters

**Step 2: Record precise findings**

Update the plan doc or development plan with the post-P0 state so the next tasks stay grounded in current evidence.

### Task 4: P1 Public-Life Bridge And Product-Path Parity

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/storage/pg/__tests__/clawti-engine-behavior.test.ts`
- Reference: `src/server/behavior-public-life-bridge.ts`
- Reference: `src/public-profile/*`

**Step 1: Write failing tests**

Add tests that demonstrate expected behavior when a chat turn should produce public-life side effects or a public-profile/plaza-visible update.

**Step 2: Verify failures**

Run a narrow Vitest subset for the new bridge-path tests and confirm they fail for the right reason.

**Step 3: Implement minimal integration**

Only integrate the public-life bridge where the kernel contract allows it and where capabilities say side effects are allowed.

**Step 4: Verify green**

Run focused tests plus any affected PG behavior tests.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts
git commit -m "feat: align public-life bridge with product chat path"
```

### Task 5: P1 Adapter / Kernel Trace And Bootstrap Parity

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
- Modify: `src/server/__tests__/engine-control-plane-debug.test.ts`
- Reference: `src/control-plane/*`
- Reference: `src/public-profile/*`

**Step 1: Write failing tests**

Add assertions that product-path runtime debug and public-profile/control-plane debug agree on:
- effective domain
- package source/runtime bootstrap metadata
- trace markers needed for glass-box inspection

**Step 2: Verify failures**

Run:

```bash
npx vitest run \
  src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts \
  src/server/__tests__/engine-control-plane-debug.test.ts
```

**Step 3: Implement minimal parity fixes**

Refactor adapter wiring so runtime/public-profile/debug share the same bootstrap truth wherever practical without broad rewrites.

**Step 4: Verify green**

Re-run the same test subset and ensure parity assertions pass.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts src/server/__tests__/engine-control-plane-debug.test.ts
git commit -m "feat: converge adapter bootstrap and trace parity"
```

### Task 6: P2 Reduce Product Adapter Fallback Surface

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/storage/pg/soulvai-engine.ts`
- Modify: `docs/API-REFERENCE.md`
- Reference: `src/server/app.ts`

**Step 1: Inventory remaining fallback/product gaps**

Classify each remaining Alan-hosted endpoint as:
- keep as local/admin-only
- move behind product adapter
- deprecate/remove from product expectations

**Step 2: Write tests before changing product behavior**

For each product-path behavior chosen for migration or deprecation, write/adjust adapter/kernel tests first.

**Step 3: Move one endpoint family at a time**

Prefer the most product-adjacent behavior first; avoid bundling unrelated admin helpers.

**Step 4: Verify with contract suite**

Run:

Run the smallest relevant test subset first, then the broader contract suite if needed.

**Step 5: Commit per endpoint family**

Use small commits like:

```bash
git commit -m "refactor: reduce fallback inside product adapters"
```

### Task 7: Final Verification

**Files:**
- No mandatory edits
- Test: `src/server/routes/__tests__/soulvai2.test.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
- Test: `src/storage/pg/__tests__/public-life-pg-store.conformance.test.ts`
- Test: `src/public-life/__tests__/sqlite-store.conformance.test.ts`

**Step 1: Run focused verification**

```bash
npx vitest run \
  src/server/routes/__tests__/soulvai2.test.ts \
  src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts \
  src/storage/pg/__tests__/public-life-pg-store.conformance.test.ts \
  src/public-life/__tests__/sqlite-store.conformance.test.ts
```

**Step 2: Run broad verification**

```bash
npm run typecheck
npm run test:contract
```

**Step 3: Optional live smoke**

Check:
- `/soulvai2/chat`
- `/soulvai2/chat/stream`

**Step 4: Commit any remaining doc/test updates**

```bash
git add .
git commit -m "test: verify kernel and product-path convergence"
```

Plan complete and saved to `docs/plans/2026-03-10-kernel-product-convergence-implementation.md`. Two execution options:

**1. Subagent-Driven (this session)** - I dispatch fresh subagent per task, review between tasks, fast iteration

**2. Parallel Session (separate)** - Open new session with executing-plans, batch execution with checkpoints

Which approach?

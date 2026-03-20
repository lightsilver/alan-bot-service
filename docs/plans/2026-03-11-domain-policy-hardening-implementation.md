# Domain Policy Hardening Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a limited-path domain-policy resolver and enforce it across entry guard, planner normalization, proactive admission, and engine audit surfaces.

**Architecture:** Resolve a compact `ResolvedDomainPolicy` object early in the engine, then thread it into the limited-path guard and planner instead of relying on scattered `domain_profile` checks or coarse proactive consent booleans. Domain policy should block or normalize behavior before planner/S2 behavior can matter on the limited path.

**Tech Stack:** TypeScript, Vitest, existing behavior-kernel entry/planner/engine modules

---

### Task 1: Domain Policy Resolver

**Files:**
- Create: `src/behavior/domain-policy/index.ts`
- Create: `src/behavior/__tests__/domain-policy.test.ts`

**Step 1: Write the failing test**

Add resolver tests for:

- `companion_safe` defaults
- `therapeutic_support` defaults
- `creator_adult` defaults with creator consent input

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/__tests__/domain-policy.test.ts`
Expected: FAIL because the resolver module does not exist.

**Step 3: Write minimal implementation**

Implement:

- `CreatorConsentRuntimeInput`
- `ResolvedDomainPolicy`
- `resolveDomainPolicy()`
- small helper functions for act/await/boundary checks

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/__tests__/domain-policy.test.ts`
Expected: PASS

### Task 2: Entry Guard Policy Precedence

**Files:**
- Modify: `src/behavior/__tests__/entry-guard.test.ts`
- Modify: `src/behavior/entry-guard.ts`

**Step 1: Write the failing test**

Add tests that expect:

- domain boundary blocks reject with `policy_blocked`
- domain boundary blocks outrank planner/S2 readiness reasons
- domain-policy audit is present on `kernel_entry`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: FAIL because entry guard has no domain-policy audit/preemption layer.

**Step 3: Write minimal implementation**

Extend the entry guard input/output to accept a domain-policy audit summary and short-circuit on domain boundary blocks before other readiness checks.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/__tests__/entry-guard.test.ts`
Expected: PASS

### Task 3: Planner Domain Whitelisting And Await Normalization

**Files:**
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/behavior/planner/index.ts`

**Step 1: Write the failing test**

Add tests that expect:

- a disallowed act is normalized by domain policy
- await urgency is clamped by domain policy
- forbidden await kinds collapse to non-awaiting closure semantics
- outing offer is gated by domain policy, not only `domain_profile`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: FAIL because planner does not consume resolved domain policy yet.

**Step 3: Write minimal implementation**

Add optional `domain_policy` input to planner resolution and normalize:

- act type
- await contract
- outing offer

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/planner/__tests__/planner.test.ts`
Expected: PASS

### Task 4: Engine Domain Policy Wiring

**Files:**
- Create: `src/server/__tests__/engine-domain-policy.test.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write the failing test**

Add engine-level tests that expect:

- proactive admission is blocked by resolved creator-consent/domain policy
- limited-path act normalization happens under domain policy even when the planner would otherwise choose another act
- domain-policy audit is surfaced in `kernel_entry`

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/engine-domain-policy.test.ts`
Expected: FAIL because engines do not resolve or pass domain policy yet.

**Step 3: Write minimal implementation**

Resolve domain policy early in both engines, pass it into entry/planner/proactive limited entry, and include audit fields in `kernel_entry`.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/engine-domain-policy.test.ts`
Expected: PASS

### Task 5: Focused Verification

**Files:**
- Modify: none

**Step 1: Run focused suites**

Run:

```bash
npx vitest run src/behavior/__tests__/domain-policy.test.ts src/behavior/__tests__/entry-guard.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/engine-domain-policy.test.ts src/server/__tests__/engine-proactive-limited.test.ts src/server/__tests__/engine-behavior-runtime.test.ts
```

Expected: PASS

**Step 2: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: PASS

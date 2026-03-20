# Alan Docs Kernel Alignment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Align the four living architecture docs with `docs/debug/specs/alan-behavior-engine-dev-spec.md` so the repo describes a single Alan behavior kernel with product adapters, explicit domain policy, shared bootstrap truth, and mandatory trace contracts.

**Architecture:** Treat the behavior-engine spec as the top-level contract and rewrite the four docs around it. Remove ambiguous "multiple engines" framing, make `domain_profile` and `Domain Policy Layer` explicit in every product/API path, and turn remaining mismatches into named architecture debts rather than implicit omissions.

**Tech Stack:** Markdown docs, repository architecture, HTTP/API contracts

---

### Task 1: Rewrite Integration Guide Around Single-Kernel Flow

**Files:**
- Modify: `docs/INTEGRATION-GUIDE.md`
- Reference: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

**Step 1: Replace the top-level mental model**

Write the guide as:

- single app
- route/auth/scope
- domain policy layer
- product/runtime adapter
- Alan behavior kernel
- control-plane/public-life/public-profile
- PG persistence + workspace execution cache

**Step 2: Rewrite product path call chains**

For `/v1/messages`, `/soulvai2/*`, `/clawti/*`, `/soulvai/*`, and `/api/v1/*`:

- describe the real route chain,
- explicitly show where domain policy is expected to bind,
- mark current hard-coded `companion_safe` behavior as transitional debt where applicable.

**Step 3: Add architecture debt section**

Document:

- `domain_profile` not yet first-class on all product routes,
- remaining Alan fallback routes,
- transitional bootstrap assembly points.

### Task 2: Rewrite Architecture Doc Around Single Kernel

**Files:**
- Modify: `docs/ARCHITECTURE.md`
- Reference: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

**Step 1: Replace "multi-engine" framing**

Describe the system as:

- one shared Alan behavior kernel,
- multiple product/runtime adapters,
- domain policy isolation around shared mechanism.

**Step 2: Add explicit layer definitions**

Layers should include:

- service surface,
- scope and domain policy,
- product/runtime adapters,
- Alan behavior kernel,
- parallel systems,
- persistence and execution cache.

**Step 3: Tighten storage language**

Differentiate:

- runtime-state truth,
- PG as persistence truth,
- workspace as execution cache.

### Task 3: Rewrite Development Plan Against Spec Debt

**Files:**
- Modify: `docs/DEVELOPMENT-PLAN.md`
- Reference: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

**Step 1: Keep completed baseline concise**

Preserve only the completed baseline needed for current context.

**Step 2: Rebuild remaining roadmap**

Make P0 items:

- `domain_profile` first-class input,
- explicit domain policy layer in product paths,
- trace contract parity,
- bootstrap/control-plane parity.

Make P1/P2 items:

- reduce Alan fallback,
- cleanup ownership boundaries,
- legacy path disposition.

**Step 3: Add acceptance gates**

Tie acceptance to:

- spec-constrained docs,
- targeted regression tests,
- restart drill,
- product-path smoke tests.

### Task 4: Rewrite API Reference Around Contracted Inputs

**Files:**
- Modify: `docs/API-REFERENCE.md`
- Reference: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

**Step 1: Reframe API families**

For every route family, distinguish:

- product contract,
- current implementation class,
- whether it hits shared kernel directly or through adapter/fallback.

**Step 2: Add domain policy notes**

For every product and PG-scope chat path:

- explain where `domain_profile` should come from,
- state the current implementation behavior,
- mark transitional mismatch if still hard-coded.

**Step 3: Add observability/control-plane notes**

Clarify:

- trace expectations,
- debug/control-plane endpoints,
- which routes are transitional fallbacks.

### Task 5: Verify Document Consistency

**Files:**
- Check: `docs/INTEGRATION-GUIDE.md`
- Check: `docs/ARCHITECTURE.md`
- Check: `docs/DEVELOPMENT-PLAN.md`
- Check: `docs/API-REFERENCE.md`

**Step 1: Run consistency search**

Run searches to ensure the docs do not claim:

- multiple top-level engines,
- domain inference from user text,
- a second internal HTTP service,
- pure-PG kernel completion.

**Step 2: Run markdown diff hygiene**

Run `git diff --check` on the four files.

**Step 3: Summarize remaining spec deltas**

List only the deltas that still exist in implementation after the doc rewrite.

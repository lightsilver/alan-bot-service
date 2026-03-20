# Regression Matrix Expansion Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Expand deterministic regression coverage with six new Tier 1 golden scenario cases first, then add a table-driven content-frame matrix for all 11 acts.

**Architecture:** Reuse the existing `src/behavior/regression/cases.ts` fixture harness for scenario cases and extend its expected-shape vocabulary rather than replacing it. After Tier 1 is stable, add a separate matrix-style regression test file for valid and invalid content-frame behavior across all acts.

**Tech Stack:** TypeScript, Vitest, fixture-backed deterministic regression harness

---

### Task 1: Extend Golden Harness Expectations

**Files:**
- Modify: `src/behavior/regression/cases.ts`
- Modify: `src/behavior/regression/__tests__/golden-cases.test.ts`

**Step 1: Write the failing test**

Add failing expectations for:

- more registered case ids
- optional expected fields (`expected_rule_id`, `expected_await_contract`, `expected_drop`, `expected_hook_consumption`, `expected_domain_policy`)

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/regression/__tests__/golden-cases.test.ts`
Expected: FAIL because the harness only knows BR-001 through BR-004 and does not understand the extended expected fields.

**Step 3: Write minimal implementation**

Extend the harness to:

- register BR-005 through BR-010
- parse richer event fixtures
- validate richer expected data

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/regression/__tests__/golden-cases.test.ts`
Expected: PASS

### Task 2: Add Tier 1 Fixture Triplets

**Files:**
- Create: `fixtures/states/br-005-proactive-initiative-collapse.state.json`
- Create: `fixtures/events/br-005-proactive-initiative-collapse.event.json`
- Create: `fixtures/expected/br-005-proactive-initiative-collapse.expected.json`
- Create: `fixtures/states/br-006-high-conflict-proactive.state.json`
- Create: `fixtures/events/br-006-high-conflict-proactive.event.json`
- Create: `fixtures/expected/br-006-high-conflict-proactive.expected.json`
- Create: `fixtures/states/br-007-proactive-retelling-drop.state.json`
- Create: `fixtures/events/br-007-proactive-retelling-drop.event.json`
- Create: `fixtures/expected/br-007-proactive-retelling-drop.expected.json`
- Create: `fixtures/states/br-008-domain-policy-blocks-proactive.state.json`
- Create: `fixtures/events/br-008-domain-policy-blocks-proactive.event.json`
- Create: `fixtures/expected/br-008-domain-policy-blocks-proactive.expected.json`
- Create: `fixtures/states/br-009-therapeutic-normalizes-protest.state.json`
- Create: `fixtures/events/br-009-therapeutic-normalizes-protest.event.json`
- Create: `fixtures/expected/br-009-therapeutic-normalizes-protest.expected.json`
- Create: `fixtures/states/br-010-await-hard-limit-collapse.state.json`
- Create: `fixtures/events/br-010-await-hard-limit-collapse.event.json`
- Create: `fixtures/expected/br-010-await-hard-limit-collapse.expected.json`

**Step 1: Write the failing test**

Create the new fixture triplets and add tests asserting each case’s expected act/constraint/outcome.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/regression/__tests__/golden-cases.test.ts`
Expected: FAIL until the harness and fixtures line up.

**Step 3: Write minimal implementation**

Adjust fixtures and harness support until:

- all BR-005 through BR-010 cases execute deterministically
- richer expected fields are asserted

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/regression/__tests__/golden-cases.test.ts`
Expected: PASS

### Task 3: Add Content-Frame Act Matrix

**Files:**
- Create: `src/behavior/regression/__tests__/content-frame-matrix.test.ts`

**Step 1: Write the failing test**

Add AF-001 through AF-011 valid cases and AF-101 through AF-111 mismatch cases as a table-driven matrix.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/behavior/regression/__tests__/content-frame-matrix.test.ts`
Expected: FAIL because the matrix file does not exist yet.

**Step 3: Write minimal implementation**

Build the matrix using current planner plans and limited reply/content-frame logic.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/behavior/regression/__tests__/content-frame-matrix.test.ts`
Expected: PASS

### Task 4: Focused Verification

**Files:**
- Modify: none

**Step 1: Run regression-focused suites**

Run:

```bash
npx vitest run src/behavior/regression/__tests__/golden-cases.test.ts src/behavior/regression/__tests__/content-frame-matrix.test.ts
```

Expected: PASS

**Step 2: Run broader affected suites**

Run:

```bash
npx vitest run src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts
```

Expected: PASS

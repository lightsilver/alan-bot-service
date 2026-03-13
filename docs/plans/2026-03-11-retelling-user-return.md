# Retelling User Return Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let limited `retelling_update` recognize when the user has come back on their own after the character last spoke, and expose that relationship signal through warmer retelling explainability without changing act routing.

**Architecture:** Keep this slice inside limited-entry and entry-guard. Detect the signal from pre-ingestion temporal state plus the pending retelling hook, then project it into the limited decision basis, retelling tone adjustment, and audit summary/reason-family. Do not widen planner contract to require pre-state.

**Tech Stack:** TypeScript, Vitest, Alan behavior runtime limited-entry path, internal api-v1 audit surface

---

### Task 1: Add failing limited-entry and runtime tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/server/__tests__/behavior-kernel-limited-entry.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

- Add a limited-entry unit test for a pending retelling hook plus an unsolicited user return window.
- Add a runtime integration test for a retelling path that should expose the new signal and adjusted explainability.

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because the new retelling return signal does not exist yet or explainability still uses the old path.

**Step 3: Write minimal implementation**

- Update limited-entry to detect the retelling-specific user-return signal from pre-state timestamps and pending hook.
- Keep the logic narrow to retelling paths only.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/server/behavior-kernel-limited-entry.ts src/behavior/entry-guard.ts
git commit -m "feat(behavior): add retelling user-return explainability"
```

### Task 2: Extend audit contract coverage

**Files:**
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing test**

- Add api-v1 response and trace assertions for the new retelling decision-basis boolean.

**Step 2: Run test to verify it fails**

Run: `npm test -- src/__tests__/api-v1-routes.test.ts`
Expected: FAIL because the field is missing from the typed decision basis contract.

**Step 3: Write minimal implementation**

- Extend the decision-basis type surface and keep it wired through existing kernel entry serialization.

**Step 4: Run test to verify it passes**

Run: `npm test -- src/__tests__/api-v1-routes.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/__tests__/api-v1-routes.test.ts src/server/behavior-kernel-limited-entry.ts src/behavior/entry-guard.ts
git commit -m "test(api): cover retelling user-return audit field"
```

### Task 3: Run focused verification

**Files:**
- Modify: none
- Test: `src/behavior/planner/__tests__/planner.test.ts`
- Test: `src/server/__tests__/engine-behavior-runtime.test.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Run focused verification**

Run: `npm test -- src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/__tests__/api-v1-routes.test.ts`

**Step 2: Run typecheck**

Run: `npm run typecheck`

**Step 3: Verify results**

- Confirm all targeted tests pass
- Confirm `tsc --noEmit` exits `0`

**Step 4: Commit**

```bash
git add docs/plans/2026-03-11-retelling-user-return-design.md docs/plans/2026-03-11-retelling-user-return.md
git commit -m "docs: add retelling user-return design and plan"
```

# Segment Contract Remaining TODOs Execution Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Close the remaining normal-chat segmentation TODOs, fix the single PG kernel-entry regression drift, and then evaluate whether the old JSON runtime-contract block should be cleaned up now or explicitly deferred.

**Architecture:** Treat backend `display_segments` as the canonical contract. Build a small Alan-native sample corpus first, drive parser and route regressions from it, and keep the existing frontend fallback narrow. Keep the unrelated old `Turn Runtime Contract` JSON block out of the segment workstream; only touch it after the segment and PG regression batches are green.

**Tech Stack:** TypeScript, Vitest, Hono routes, Alan PG engine, backend display-segment parser

---

### Task 1: Canonical Alan Sample Corpus

**Files:**
- Modify: `docs/plans/2026-03-31-segment-contract-audit.md`
- Modify: `docs/plans/2026-03-31-segment-contract-implementation-plan.md`
- Create: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Write the sample corpus file**

Include a small backend-native corpus covering:
- narration-first + dialogue-after
- dialogue-first + trailing third-person action line
- double-asterisk narration + plain dialogue continuation
- quoted dialogue with narration
- pure dialogue
- pure narration

Each sample must include:
- `name`
- `input`
- exact expected `DisplaySegment[]`
- optional `notes`

**Step 2: Save the segment audit and plan in the tracked repo**

Make sure the two segment docs exist in the tracked `alan-bot-service` repo, not only in an untracked worktree path.

**Step 3: Verify**

Run:

```bash
test -f src/action/__tests__/fixtures/display-segment-samples.ts
git ls-files docs/plans/2026-03-31-segment-contract-audit.md docs/plans/2026-03-31-segment-contract-implementation-plan.md
```

### Task 2: Rebuild Backend Parser Tests From the Corpus

**Files:**
- Modify: `src/action/__tests__/display-segment-parser.test.ts`
- Modify: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Write failing tests first**

Refactor the parser tests to iterate over the corpus and assert exact backend `DisplaySegment[]`.

The minimum failing coverage must include:
- dialogue-first Chinese line followed by a third-person action line
- narration marker followed by plain dialogue continuation
- mixed output that must not collapse into narration-only

**Step 2: Run red**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts
```

Expected:
- either existing failures on newly-added corpus rows
- or proof that the current parser already handles them

**Step 3: Implement the smallest parser change only if red is real**

If any new corpus row fails:
- modify only `src/action/adapters/display-segment-parser.ts`
- keep the parser backend-native
- do not port frontend classifier logic wholesale

**Step 4: Run green**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts
pnpm exec tsc --noEmit
```

### Task 3: Add Route-Level `display_segments` Regression

**Files:**
- Modify: `src/server/routes/__tests__/soulvai2.test.ts`
- Modify: `src/server/routes/__tests__/clawti.test.ts`
- Modify: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Pick 2-3 corpus rows that previously regressed visually**

At minimum include:
- one mixed narration+dialogue row
- one narration-marker + plain dialogue row

**Step 2: Write route-level assertions**

For each selected sample:
- feed its `input` into the mocked route response
- assert the route returns the expected `display_segments`

**Step 3: Run focused verification**

Run:

```bash
pnpm exec vitest run src/server/routes/__tests__/soulvai2.test.ts src/server/routes/__tests__/clawti.test.ts
```

### Task 4: Fix the PG Kernel-Entry Regression Drift

**Files:**
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Isolate the failing assertion**

The current failing test is:
- `runs the public-life bridge during normal chat when kernel entry allows side effects`

Update the expectation to match the current normalized System1 structure without loosening the assertion beyond usefulness.

**Step 2: Run the targeted test red/green**

Run:

```bash
pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts --testTimeout=20000
```

Expected:
- the single public-life bridge drift is fixed
- no new failures are introduced in the file

### Task 5: Evaluate the Old JSON `Turn Runtime Contract`

**Files:**
- Maybe Modify: `src/coordinator/pipeline.ts`
- Maybe Modify: `src/coordinator/pipeline-runtime-contract.source.test.ts`
- Maybe Modify: `docs/plans/2026-03-31-full-path-variable-utilization-audit.md`

**Step 1: Decide whether to change code now**

Only change the old JSON block now if:
- the change is local to `pipeline.ts`
- it does not alter the new gated `behaviorRuntimeContext`
- it can be covered by a focused source test

Otherwise:
- leave runtime behavior unchanged
- document that this remains a low-priority cleanup item

**Step 2: If implemented, use TDD**

Run:

```bash
pnpm exec tsx --test src/coordinator/pipeline-runtime-contract.source.test.ts
```

Then make the minimal change and rerun the same command.

### Task 6: Final Verification and Commit

**Files:**
- No extra code files required

**Step 1: Run focused verification**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts src/server/routes/__tests__/soulvai2.test.ts src/server/routes/__tests__/clawti.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts --testTimeout=20000
pnpm exec tsx --test src/coordinator/pipeline-runtime-contract.source.test.ts
pnpm exec tsc --noEmit
```

**Step 2: Commit in one repo-local batch**

Recommended commit split:
1. `docs + segment corpus + parser/route regressions`
2. `pg kernel-entry regression fix`
3. optional `old runtime contract cleanup`

**Step 3: Keep claims honest**

Do not claim:
- segment contract is solved for all future output styles
- frontend fallback can be removed
- all runtime-contract cleanup is complete

Claim only:
- which segment shapes are now guarded by corpus + route regressions
- whether the PG kernel-entry suite is back to green
- whether the old JSON runtime-contract block was cleaned up or explicitly deferred

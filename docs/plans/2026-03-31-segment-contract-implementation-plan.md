# Segment Contract Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make normal chat segmentation stable by using backend-native parsing rules derived from real Alan output, without copying the frontend parser wholesale.

**Architecture:** Keep backend `display_segments` as the primary contract. Strengthen it using a production-like Alan sample corpus and narrow parser improvements. Frontend fallback remains a safety net, not the main truth. If parser-only repair proves insufficient, phase 2 escalates to an explicit segment contract emitted by Alan itself.

**Tech Stack:** TypeScript, Vitest, Hono routes, alan action adapters, production-sample regression fixtures

---

### Task 1: Build a Canonical Alan Sample Corpus

**Files:**
- Create: `docs/plans/2026-03-31-segment-contract-audit.md`
- Create: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Collect real Alan output shapes**

Build a small corpus of production-like examples covering:

1. narration-first + dialogue-after
2. dialogue-first + trailing action narration
3. double-asterisk narration + plain dialogue continuation
4. quoted dialogue with narration
5. pure dialogue
6. pure narration

**Step 2: Keep samples backend-native**

Do not derive these samples from frontend parser behavior.
Use:
- production outputs already observed
- backend route responses
- Alan-native test fixtures

### Task 2: Lock Failing Backend Parser Tests First

**Files:**
- Modify: `src/action/__tests__/display-segment-parser.test.ts`
- Create or Modify: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Add failing tests from the sample corpus**

Each test should assert the expected backend `DisplaySegment[]` exactly.

**Step 2: Cover the known bad patterns**

At minimum:

1. dialogue-first Chinese line followed by third-person action line
2. narration marker followed by multi-sentence plain dialogue
3. mixed output that previously collapsed into narration-only

**Step 3: Verify they fail for the right reason**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts
```

Expected:
- failures show the backend parser’s current misclassification, not unrelated runtime issues

### Task 3: Implement Backend-Native Parser Improvements

**Files:**
- Modify: `src/action/adapters/display-segment-parser.ts`
- Reference: `src/action/__tests__/display-segment-parser.test.ts`

**Step 1: Prefer backend-native parsing strategy**

Priority order:

1. explicit markers
2. quote-aware parsing
3. backend-native mixed-sentence / mixed-line rules derived from Alan sample shapes

**Step 2: Do not wholesale copy frontend logic**

If a frontend idea is used later, it must first be reduced to:
- the minimal backend-native rule needed
- with its own backend test proving why it belongs

**Step 3: Keep parser scope narrow**

The backend parser should only do enough to produce a stable `display_segments` contract.
It should not become a second giant, product-specific text-analysis engine.

**Step 4: Verify**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts
pnpm exec tsc --noEmit
```

### Task 4: Decide If Explicit Segment Contract Is Needed

**Files:**
- No implementation by default

**Decision gate:**

If parser improvements still require broad fragile heuristics, escalate to:

- an explicit Alan-emitted segment contract

That future phase should ensure the generator itself emits stable segment boundaries so the parser guesses less.

### Task 5: Keep Frontend Fallback Narrow

**Files:**
- No implementation in this plan

**Rule:**

Frontend fallback is allowed only as a narrow safety net for obviously bad backend segments.

It must not replace backend `display_segments` as the primary truth without a separate explicit decision.

### Task 6: Verification

**Files:**
- No code changes required

**Step 1: Route-level verification**

Verify that:
- backend routes return corrected `display_segments`
- the same reply no longer collapses into narration-only when it clearly contains dialogue

**Step 2: Browser/product verification**

Only after backend parser truth is corrected:
- verify the product surface no longer renders the affected message as narration-only

### Task 7: Commit Strategy

**Step 1: Commit in repo-local batches**

Recommended split:

1. sample corpus + failing tests
2. backend parser fix
3. optional follow-up docs update

**Step 2: Keep claims honest**

Do not claim:
- segmentation is permanently solved for all future styles
- backend and frontend parsers are fully unified

Claim only:
- which Alan sample shapes are now correctly handled by backend `display_segments`

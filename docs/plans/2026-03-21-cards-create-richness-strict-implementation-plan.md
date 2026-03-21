# Cards Create Richness Strict Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `cards/create(full)` produce the same grade of canonical Alan card as free-text generation and reject degraded outputs instead of silently succeeding.

**Architecture:** Keep `AlanCardV1` as the single runtime truth. Strengthen the structured-create path so it builds richer source material, treats key writers as required, retries provider-filter failures, and only returns success after the final canonical card passes a strict quality gate.

**Tech Stack:** TypeScript, Hono routes, existing generator pipeline, Vitest, local workspace export, provider-backed LLM clients.

---

### Task 1: Document the strict-create target

**Files:**
- Create: `docs/plans/2026-03-21-cards-create-richness-strict-design.md`
- Create: `docs/plans/2026-03-21-cards-create-richness-strict-implementation-plan.md`
- Modify: `docs/CARD-GENERATION-GUIDE.md`
- Modify: `docs/API-REFERENCE.md`
- Modify: `docs/ARCHITECTURE.md`

**Step 1: Write the design and plan docs**

Document:
- strict writer requirements
- no degraded success
- DB-export baseline comparison as final acceptance

**Step 2: Update main docs**

Document current truth plus the active gap:
- `cards/create` already returns final card
- richness still trails free-text baseline
- next hardening target is strict create quality

### Task 2: Centralize structured-create source material building

**Files:**
- Modify: `src/server/routes/cards.ts`
- Modify: `src/card-import/generator/index.ts`
- Test: `src/server/routes/__tests__/cards.test.ts`
- Test: `src/card-import/__tests__/generator-alan.test.ts`

**Step 1: Write failing tests**

Cover:
- structured create includes rich source sections
- tags/interests/greeting/examples/system prompt all contribute to source material
- create path invokes full generation helpers

**Step 2: Run tests**

Run:
- `npm test -- src/server/routes/__tests__/cards.test.ts src/card-import/__tests__/generator-alan.test.ts`

Expected: FAIL on missing structured richness assertions

**Step 3: Implement richer source building**

Implement:
- richer field normalization
- richer source text assembly
- explicit reuse of the full generator path

**Step 4: Re-run tests**

Expected: PASS

### Task 2.1: Pass full embedding config through structured create

**Files:**
- Modify: `src/server/routes/cards.ts`
- Test: `src/server/routes/__tests__/cards.test.ts`

**Step 1: Write failing tests**

Cover:
- `cards/create` forwards `baseUrl + apiKey + model` into embedding backfill config
- `include_embeddings=true` returns embedding arrays instead of null

**Step 2: Run tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: FAIL on incomplete embedding config propagation

**Step 3: Implement**

Implement:
- full `embeddingConfig` propagation from `engine.config`
- keep response stripping behavior only when `include_embeddings=false`

**Step 4: Re-run tests**

Expected: PASS

### Task 3: Add strict writer execution mode

**Files:**
- Modify: `src/card-import/generator/index.ts`
- Modify: `src/card-import/generator/types.ts`
- Modify: `src/card-import/generator/soul-writer.ts`
- Modify: `src/card-import/generator/greeting-writer.ts`
- Modify: `src/card-import/generator/wi-generator.ts`
- Test: `src/card-import/__tests__/generator-alan.test.ts`

**Step 1: Write failing tests**

Cover:
- strict mode treats WI/greetings/soul as required
- strict mode surfaces writer failure
- strict mode does not return partial final cards

**Step 2: Run tests**

Run: `npm test -- src/card-import/__tests__/generator-alan.test.ts`
Expected: FAIL

**Step 3: Implement strict mode**

Implement:
- `strict: true` option
- required writer handling
- error propagation for incomplete cards

**Step 4: Re-run tests**

Expected: PASS

### Task 4: Add provider-filter retry without output downgrade

**Files:**
- Modify: `src/card-import/generator/soul-writer.ts`
- Modify: `src/card-import/generator/greeting-writer.ts`
- Modify: `src/card-import/generator/wi-generator.ts`
- Possibly modify: `src/card-import/generator/llm-client.ts`
- Test: `src/card-import/__tests__/generator-alan.test.ts`

**Step 1: Write failing tests**

Cover:
- retry path on content-filter style error
- second attempt uses safer source packaging
- success still requires full writer output

**Step 2: Run tests**

Run: `npm test -- src/card-import/__tests__/generator-alan.test.ts`
Expected: FAIL

**Step 3: Implement retries**

Implement:
- bounded retry count
- safer structured retry payload
- no empty fallback output

**Step 4: Re-run tests**

Expected: PASS

### Task 5: Add final-card quality gate

**Files:**
- Modify: `src/card-import/generator/index.ts`
- Modify: `src/card-import/behavior-contract.ts`
- Test: `src/card-import/__tests__/generator-alan.test.ts`
- Test: `src/card-import/__tests__/alan-format.test.ts`

**Step 1: Write failing tests**

Cover:
- missing `soul_md` fails
- missing `impulse_md` fails
- missing behavior keys fails
- low WI/greeting counts fail

**Step 2: Run tests**

Run:
- `npm test -- src/card-import/__tests__/generator-alan.test.ts src/card-import/__tests__/alan-format.test.ts`

Expected: FAIL

**Step 3: Implement the quality gate**

Implement:
- reusable validator
- strict response failure on incomplete card
- embedding coverage gate for embedding-enabled structured create

**Step 4: Re-run tests**

Expected: PASS

### Task 6: Verify against the Elon offline baseline

**Files:**
- Verify only

**Step 1: Use current `.env.local`**

Require:
- `ALAN_IMPORT_LLM_MODEL=gpt-5.4`

**Step 2: Run the structured-create comparison**

Input:
- `card#10.txt`-equivalent structured fields

Expected:
- final card richness metrics approach or exceed the stored baseline thresholds

**Step 3: Record the comparison**

Write:
- metric summary
- remaining deficit, if any
- embedded WI count
- whether exported `.alan.json` reaches the expected MB-level response shape when `include_embeddings=true`

**Step 4: Verify chat consumes the stored embeddings**

Check:
- created workspace loads WI entries with non-null embedding from PG
- query embedding is generated during chat
- semantic scorer runs on real vectors, not text-only fallback

### Task 7: Commit backend strict-create work

**Files:**
- All modified files in this repo

**Step 1: Verify**

Run:
- `npm test -- src/server/routes/__tests__/cards.test.ts src/card-import/__tests__/generator-alan.test.ts src/card-import/__tests__/alan-format.test.ts`
- `npm run typecheck`

**Step 2: Commit**

```bash
git add docs src
git commit -m "feat: harden cards create richness gate"
```

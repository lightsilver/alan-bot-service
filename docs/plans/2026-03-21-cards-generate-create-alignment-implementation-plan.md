# Cards Generate/Create Alignment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `alan-bot-service` expose a complete public card-generation surface for `soulvai2`, including `generate(full)` and `create(full)` responses that return canonical `AlanCardV1` runtime packages.

**Architecture:** Keep `AlanCardV1` as the runtime canonical package and keep the create/generate endpoints as Alan-owned semantic compilation entrypoints. `soulvai2` will consume these endpoints and perform product projection locally; `alan-bot-service` should not own product-specific page projections.

**Tech Stack:** Hono route forwarding, existing `cardRoutes`, existing generator/import pipeline, `exportAlanCard`, Vitest.

---

### Task 1: Document the endpoint contract

**Files:**
- Create: `docs/plans/2026-03-21-cards-generate-create-alignment-implementation-plan.md`
- Modify later: `docs/API-REFERENCE.md`
- Modify later: `docs/ARCHITECTURE.md`
- Modify later: `docs/DEVELOPMENT-PLAN.md`
- Modify later: `docs/INTEGRATION-GUIDE.md`
- Modify later: `docs/CARD-GENERATION-GUIDE.md`

**Step 1: Write the endpoint contract**

Document:
- `POST /api/v1/cards/generate`
- `POST /api/v1/cards/create`
- `output: 'summary' | 'full'`
- `include_embeddings`
- full-mode response shape with `manifest_id` and canonical `AlanCardV1`

**Step 2: Save the plan**

Run: no command needed beyond file creation
Expected: plan file exists in `docs/plans/`

### Task 2: Add full-mode response helpers to card routes

**Files:**
- Modify: `src/server/routes/cards.ts`
- Test: `src/server/routes/__tests__/cards.test.ts`

**Step 1: Write failing tests**

Cover:
- `/admin/cards/generate` returns full `AlanCardV1` when `output=full`
- `/admin/cards/create` returns full `AlanCardV1` when `output=full`
- `include_embeddings=false` strips embeddings in response only
- `manifest_id` is returned in full mode

**Step 2: Run tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: FAIL

**Step 3: Implement response shaping**

Implement:
- parse `output` and `include_embeddings`
- use `exportAlanCard(ws)` after workspace import/generation
- build summary/full response branches without changing saved workspace truth

**Step 4: Run tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: PASS

### Task 3: Expose `/api/v1/cards/generate` and `/api/v1/cards/create`

**Files:**
- Modify: `src/server/routes/api-v1.ts`
- Test: `src/server/routes/__tests__/cards.test.ts`

**Step 1: Write failing coverage**

Cover:
- `/api/v1/cards/generate` forwards to `/admin/cards/generate`
- `/api/v1/cards/create` forwards to `/admin/cards/create`

**Step 2: Run tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: FAIL

**Step 3: Implement the forwards**

Add:
- `app.post('/api/v1/cards/generate', ...)`
- `app.post('/api/v1/cards/create', ...)`

**Step 4: Run tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: PASS

### Task 4: Revise the main docs to match the implemented truth

**Files:**
- Modify: `docs/API-REFERENCE.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/DEVELOPMENT-PLAN.md`
- Modify: `docs/INTEGRATION-GUIDE.md`
- Modify: `docs/CARD-GENERATION-GUIDE.md`

**Step 1: Update API index and examples**

Document:
- both `generate` and `create`
- full-mode response
- `AlanCardV1` as canonical runtime package, not page projection

**Step 2: Update architecture wording**

Document:
- `soulvai2` consumes these endpoints as create semantics
- page projection belongs in `soulvai2`, not in Alan

### Task 5: Verify the repo

**Files:**
- Verify only

**Step 1: Run route tests**

Run: `npm test -- src/server/routes/__tests__/cards.test.ts`
Expected: PASS

**Step 2: Run broader checks**

Run:
- `npm run verify:soulvai2:release-gate`

Expected: PASS or explicit documented residual risk

**Step 3: Commit**

```bash
git add docs src/server/routes
git commit -m "feat: expose full card generate and create api"
```

# Soulvai2 Runtime Convergence Round 2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Finish the remaining `soulvai2`-only convergence work without touching `/api/v1`.

**Architecture:** Keep `Alan behavior engine` as the shared kernel, keep `AlanBotEngine` as the `soulvai2` PG product adapter, and close the remaining gaps around canonical domain bootstrap, route-visible side-effect audit, release gating, and repo-hosted skills. The implementation must preserve backward compatibility through legacy aliases while making the `soulvai2` main path easier to reason about and safer to ship.

**Tech Stack:** TypeScript, Hono, Vitest, pg

---

### Task 1: Canonicalize soulvai2 domain bootstrap

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/clawti-card-data-pg.ts`
- Create: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-card-data-pg.test.ts`

**Step 1: Write failing tests**

Cover:
- preset `runtime_domain_profile` wins over agent metadata
- missing bootstrap domain gets defaulted to `companion_safe`
- missing mirror field gets backfilled

**Step 2: Run test to verify it fails**

Run:
```bash
npx vitest run src/storage/pg/__tests__/clawti-card-data-pg.test.ts
```

**Step 3: Implement minimal code**

- add a canonical domain resolver
- add bootstrap ensure/backfill on profile load/materialization
- keep metadata mirror for compatibility

**Step 4: Run test to verify it passes**

Run:
```bash
npx vitest run src/storage/pg/__tests__/clawti-card-data-pg.test.ts
```

### Task 2: Expose product-visible bootstrap and side-effect audit

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/server/routes/shared/pg-chat-routes.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/server/routes/__tests__/soulvai2.test.ts`

**Step 1: Write failing tests**

Cover:
- `effective_domain_profile` in JSON response
- `public_life_bridge` in JSON response when present
- same fields in stream final event payload

**Step 2: Run test to verify it fails**

Run:
```bash
npx vitest run src/server/routes/__tests__/soulvai2.test.ts
```

**Step 3: Implement minimal code**

- include route-visible audit fields in `soulvai2` responses

**Step 4: Run test to verify it passes**

Run:
```bash
npx vitest run src/server/routes/__tests__/soulvai2.test.ts
```

### Task 3: Add latest-14 release gate

**Files:**
- Modify: `/Users/lightsilver/workspace/alan-bot-service/scripts/soulvai2-profile-injection-drill.ts`
- Create: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/soulvai2-profile-injection-gate.ts`
- Create: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/soulvai2-profile-injection-gate.test.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/package.json`

**Step 1: Write failing tests**

Cover:
- gate fails when any latest-14 row has missing materialization
- gate passes when all rows are complete
- optional report path parsing

**Step 2: Run test to verify it fails**

Run:
```bash
npx vitest run src/storage/pg/__tests__/soulvai2-profile-injection-gate.test.ts
```

**Step 3: Implement minimal code**

- compute gate verdict from drill result
- add `--report=...` option
- add `npm run verify:soulvai2:release-gate`

**Step 4: Run test to verify it passes**

Run:
```bash
npx vitest run src/storage/pg/__tests__/soulvai2-profile-injection-gate.test.ts
```

### Task 4: Advance AlanBotEngine module naming

**Files:**
- Create: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/alan-bot-engine.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/server/routes/shared/pg-chat-routes.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/server/routes/soulvai2.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/server/routes/clawti.ts`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write failing/coverage test**

Cover:
- new module exports `AlanBotEngine`
- legacy import keeps working

**Step 2: Run test to verify it fails**

Run:
```bash
npx vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
```

**Step 3: Implement minimal code**

- add new module path
- keep old path as compatibility layer

**Step 4: Run test to verify it passes**

Run:
```bash
npx vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
```

### Task 5: Repo skills and repo agent guidance

**Files:**
- Create: `/Users/lightsilver/workspace/alan-bot-service/AGENTS.md`
- Modify: `/Users/lightsilver/workspace/alan-bot-service/skills/README.md`
- Modify: repo skills under `/Users/lightsilver/workspace/alan-bot-service/skills/`

**Step 1: Write/update minimal checks**

- no automated test needed
- must keep `git diff --check` clean

**Step 2: Implement**

- document repo skills as canonical project source
- explain which old Claude skills were intentionally vendored vs omitted

### Task 6: Verify end to end

**Files:**
- No code change required

**Step 1: Run verification**

```bash
npx vitest run \
  src/storage/pg/__tests__/clawti-card-data-pg.test.ts \
  src/server/routes/__tests__/soulvai2.test.ts \
  src/storage/pg/__tests__/soulvai2-profile-injection-drill.test.ts \
  src/storage/pg/__tests__/soulvai2-profile-injection-gate.test.ts \
  src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts

npm run typecheck
zsh -lc 'set -a; source .env.local; set +a; npm run drill:soulvai2:profile-injection'
```

**Step 2: Run live smoke**

Hit:
- `/health`
- `/soulvai2/health`
- `/soulvai2/chat`

**Step 3: Commit**

```bash
git add .
git commit -m "feat: finish soulvai2 runtime convergence round 2"
```

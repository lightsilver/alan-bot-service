# Alan .env.local Consolidation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make repo-root `.env.local` the default local source for Alan engine development, common test entrypoints, and env-dependent scripts, while keeping business code reading `process.env`.

**Architecture:** Add a shared local env loader that parses repo-root `.env.local` and backfills `process.env` without overriding already-exported values. Wire server startup and selected script/test entrypoints to that loader, then add focused tests for load behavior and precedence.

**Tech Stack:** Node.js, TypeScript, tsx, Vitest, package.json scripts

---

### Task 1: Inspect the concrete env-loading entrypoints

**Files:**
- Modify: `docs/plans/2026-03-20-env-local-consolidation.md`
- Read: `src/server/index.ts`
- Read: `src/server/config.ts`
- Read: `src/testing/local-regression-context.ts`
- Read: `package.json`
- Read: `scripts/*.ts`

**Step 1: Read the current entrypoints**

Read the files that currently start the server, launch tests, or manually parse `.env.local`.

**Step 2: Confirm the minimal write set**

Expected write set:
- `src/testing/local-env.ts` or `src/server/local-env.ts`
- `src/server/index.ts`
- selected `scripts/*.ts`
- `package.json`
- tests covering the loader

**Step 3: Commit**

Do not commit yet; continue to the failing tests first.

### Task 2: Write the failing loader tests

**Files:**
- Create: `src/testing/__tests__/local-env.test.ts`
- Read: `src/testing/__tests__/local-regression-context.test.ts`

**Step 1: Write the failing test**

Add tests that verify:
- loader reads repo-root `.env.local`
- loader populates unset env vars
- loader does not override pre-existing env vars
- loader can require the file for scripts that need it

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/testing/__tests__/local-env.test.ts`

Expected: FAIL because the loader module or behavior does not exist yet.

**Step 3: Commit**

Do not commit yet; implement the minimal loader.

### Task 3: Implement the shared local env loader

**Files:**
- Create: `src/testing/local-env.ts`
- Test: `src/testing/__tests__/local-env.test.ts`

**Step 1: Write minimal implementation**

Implement a helper that:
- resolves repo root
- reads `.env.local`
- parses simple `KEY=value` lines safely
- fills only missing `process.env` entries by default
- optionally throws when `required: true`

**Step 2: Run test to verify it passes**

Run: `npx vitest run src/testing/__tests__/local-env.test.ts`

Expected: PASS

**Step 3: Refactor**

Keep API small. Avoid building a general env framework.

### Task 4: Write failing integration tests for server startup usage

**Files:**
- Modify: `src/server/__tests__/config.test.ts`
- Read: `src/server/index.ts`

**Step 1: Write the failing test**

Add a focused test that proves the startup path can load `.env.local` defaults without requiring shell `source`.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/__tests__/config.test.ts`

Expected: FAIL because startup path does not yet invoke the loader.

### Task 5: Wire the server startup path to the loader

**Files:**
- Modify: `src/server/index.ts`
- Possibly modify: `src/server/config.ts`
- Test: `src/server/__tests__/config.test.ts`

**Step 1: Write minimal implementation**

Call the shared loader at startup before config is resolved.

**Step 2: Run test to verify it passes**

Run: `npx vitest run src/server/__tests__/config.test.ts`

Expected: PASS

### Task 6: Write failing tests for local regression context compatibility

**Files:**
- Modify: `src/testing/__tests__/local-regression-context.test.ts`
- Read: `src/testing/local-regression-context.ts`

**Step 1: Write the failing test**

Adjust or add a test that confirms the existing local regression context still honors `.env.local`, but now through the shared loader path or shared parsing logic.

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/testing/__tests__/local-regression-context.test.ts`

Expected: FAIL if the integration still duplicates old parsing logic.

### Task 7: Refactor local regression context to share the loader

**Files:**
- Modify: `src/testing/local-regression-context.ts`
- Test: `src/testing/__tests__/local-regression-context.test.ts`

**Step 1: Write minimal implementation**

Replace duplicated `.env.local` file handling with the shared loader or a shared parse helper.

**Step 2: Run test to verify it passes**

Run: `npx vitest run src/testing/__tests__/local-regression-context.test.ts`

Expected: PASS

### Task 8: Update env-dependent scripts to use the loader

**Files:**
- Modify: `scripts/test-generator.ts`
- Modify: `scripts/rerun-wi.ts`
- Modify: `scripts/batch-generate-cards.ts`
- Modify: `scripts/restart-persistence-drill.ts`
- Modify: `src/scripts/multi-turn-e2e.ts`

**Step 1: Write the failing test or verification target**

For scripts without direct tests, define static verification:
- script imports the shared loader
- stale `--env-file=.env.local` usage text is removed or clarified
- required scripts explicitly request `required: true`

**Step 2: Implement minimal code changes**

At the top of each env-dependent script, invoke the shared loader.

**Step 3: Run targeted verification**

Run: `rg -n "env-file=.env.local|source \\.env.local" scripts src package.json`

Expected: only intentional references remain.

### Task 9: Make package.json default local workflows use `.env.local`

**Files:**
- Modify: `package.json`

**Step 1: Write the failing verification**

Define the expected script behavior:
- `pnpm dev` loads `.env.local`
- `pnpm start` loads `.env.local`
- `dev:local` is removed or becomes an alias with no special logic

**Step 2: Implement minimal script changes**

Use a single startup path rather than maintaining separate local and non-local dev commands.

**Step 3: Run targeted verification**

Run: `node -e "const pkg=require('./package.json'); console.log(pkg.scripts.dev, pkg.scripts.start)"`

Expected: both commands route through the unified startup path.

### Task 10: Add `.env.local.example`

**Files:**
- Create: `.env.local.example`

**Step 1: Write the file**

Include grouped examples for:
- DB URLs and schema
- service keys
- workspace/agent identity
- S1/S2 endpoints, model names, API keys, API format
- embedding
- timeouts, max tokens, debug and behavior switches

**Step 2: Verify coverage**

Run: `rg -o "ALAN_[A-Z0-9_]+|CLAWTI_[A-Z0-9_]+|SOULVAI_[A-Z0-9_]+" src scripts package.json | sort -u`

Expected: `.env.local.example` covers the common local-development/test variables, not every niche test-only env.

### Task 11: Run focused verification

**Files:**
- Test: `src/testing/__tests__/local-env.test.ts`
- Test: `src/testing/__tests__/local-regression-context.test.ts`
- Test: `src/server/__tests__/config.test.ts`

**Step 1: Run the focused tests**

Run:
- `npx vitest run src/testing/__tests__/local-env.test.ts`
- `npx vitest run src/testing/__tests__/local-regression-context.test.ts`
- `npx vitest run src/server/__tests__/config.test.ts`

Expected: PASS

**Step 2: Run a static grep check**

Run: `rg -n "env-file=.env.local|source \\.env.local" scripts src package.json`

Expected: no stale ad-hoc loading patterns remain outside clearly intentional docs or compatibility cases.

### Task 12: Final review and commit

**Files:**
- Review all modified files

**Step 1: Review for scope control**

Make sure the change only unifies local env loading. Do not fold runtime workspace configs into this work.

**Step 2: Commit**

```bash
git add package.json .env.local.example docs/plans/2026-03-20-env-local-consolidation-design.md docs/plans/2026-03-20-env-local-consolidation.md src/testing/local-env.ts src/testing/__tests__/local-env.test.ts src/testing/local-regression-context.ts src/testing/__tests__/local-regression-context.test.ts src/server/index.ts src/server/__tests__/config.test.ts scripts/test-generator.ts scripts/rerun-wi.ts scripts/batch-generate-cards.ts scripts/restart-persistence-drill.ts src/scripts/multi-turn-e2e.ts
git commit -m "feat: unify local env loading around .env.local"
```

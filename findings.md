# Findings

## Initial
- Workspace root: `/media/jehuty/4A20C54820C53BA7/openclawVPS/alan`
- Target result path exists: `/tmp/alan-e2e/results`
- Target workspaces exist:
  - `/tmp/alan-e2e/workspace-ran`
  - `/tmp/alan-e2e/workspace-frieren`
- Repo contains unrelated untracked files; no cleanup or source edits will be done.

## Verification Findings
- `src/storage/database.ts`, `src/storage/wi-store.ts`, and `src/wi-engine/disclosure.ts` are the correct local modules for the requested probes.
- The original one-liners using `./src/.../*.js` from `tsx -e` did not resolve in this checkout; equivalent read-only probes succeeded using `.ts` imports.
- Ran workspace:
  - 61 total WI entries
  - 58 keyless, 57 constant, 18 enabled
  - 1 keyless non-constant entry, and it has `embedding_priority=high`
  - 61/61 embeddings ready
  - positions: 57 `before_char`, 4 `after_char`
  - no entries define `depth`
- Frieren workspace:
  - 55 total WI entries
  - 6 keyless, 6 constant, 55 enabled
  - 0 keyless non-constant entries
  - 55/55 embeddings ready
  - positions: 14 `before_char`, 41 `after_char`
  - no entries define `depth`
- Disclosure defaults:
  - `maxPerTurn=5`
  - `maxTokensPerTurn=2000`
  - `noveltyDecay=0.3`
  - `noveltyWindow=5`
- Constant-entry runtime behavior:
  - pipeline separates constant vs non-constant WI before activation/disclosure
  - Ran has 14 enabled constants and 43 disabled constants
  - Frieren has 6 enabled constants and 0 disabled constants

## WI Directory E2E
- Requested command: `NODE_TLS_REJECT_UNAUTHORIZED=0 npx tsx test-workspace/e2e-wi-directory.ts`
- Required output files:
  - `e2e-results/wi-directory/dialogue.md`
  - `e2e-results/wi-directory/traces-summary.json`
- Required raw trace checks per turn:
  - S1 input references `World Info Directory`
  - directory entry format is `[id] keys — label`
  - S1 `wi_expansion` references valid entry ids
  - S2 system prompt includes the full content of S1-selected WI entries
- Actual run outcome:
  - command exited `0`
  - all five turns failed at chat time with `404 404 Not Found`
  - no successful turns were pushed into the result arrays
- `dialogue.md` contains only the top-level heading
- `traces-summary.json` and `traces-full.json` are `[]`
- `/tmp/alan-e2e/workspace-frieren/tenants/default/traces` does not exist, so
  there are no raw trace files to inspect for this run

## Orion Card Generation + Conversation E2E
- Source text file exists at
  `/mnt/nas/vault/tasks/active/alan-card-gen-review/orion-source.txt`
  and is `8516` bytes.
- The repo-level `.env` and `.env.e2e` files do not define a checked-in
  `SERVICE_KEY`; local stack tooling and docs use `ALAN_SERVICE_KEY` instead.
- A plain `node dist/server/index.js` launch on port `7088` works, but a
  background `nohup` launch exits immediately in this environment without
  useful logs.
- Launching against
  `/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/test-workspace/manual-run`
  picks up tenant-level `internal/models.json` overrides and switches to
  `Local Mock S1` / `Local Mock S2`.
- Launching against a fresh workspace root `/tmp/orion-e2e-workspace` avoids
  those model overrides; the server starts cleanly on port `7088` and will use
  the process env for service key and LLM configuration.
- `POST /admin/cards/generate` with the full Orion source text returned
  `404 Not Found` from the live server.
- No generated workspace artifacts were written under
  `/tmp/orion-e2e-workspace/tenants/default`; all expected files checked in
  Step 3 are missing.
- The conversation scenario file contains `3` scenarios and `20` total turns.
- Every attempted `POST /soulvai/chat` call during the scripted scenario run
  returned `404 Not Found`.
- Saved raw results JSON to
  `/mnt/nas/vault/tasks/active/orion-e2e-test/results/conversation-logs.json`;
  it parses successfully and records:
  - card generation status code `404`
  - `3` scenarios
  - `20` turns
  - turn status counts `{404: 20}`

## 2026-03-20 PRD Completion Audit
- `docs/debug/specs/alan-behavior-engine-dev-spec.md` is broad and covers 14
  sections, but the repo’s own `docs/DEVELOPMENT-PLAN.md` already states that
  the main remaining P0 gaps are domain-policy first-class parity, bootstrap
  truth convergence, and full trace-contract convergence.
- Runtime state is materially implemented and persisted in PG with file
  fallback/cache. The PG-backed store validates `schema_version = 1`, persists
  JSONB by `(workspace_key, user_id)`, and merges identity/session/domain at
  load time.
- The runtime state implementation includes more than the minimal top-level
  draft shown near the beginning of the PRD: persisted identity currently also
  carries `domain_profile`, so the code has moved beyond the earlier example.
- `soulvai2` main chat routes treat `domain_profile` as a real input and return
  `effective_domain_profile`; tests cover explicit domain separation and
  metadata-derived fallback.
- `api-v1` still contains `companion_safe` defaults in some debug/public-life
  paths (`/api/v1/debug/behavior/public-life/simulate`,
  `/api/v1/debug/control-plane/runtime`, `/api/v1/debug/control-plane/compare`),
  so domain-policy convergence is not fully closed on every PG-scoped surface.
- Control-plane bootstrap parity is substantially implemented:
  `RuntimeBootstrapSource`, runtime/public-profile debug summaries, and compare
  routes all exist, with passing parity-focused tests.
- Trace/debug contract is substantially implemented for stage debug:
  traces carry `trace_version`, `run_kind`, `debug_capability_level`, and a
  `stage_envelope` with `t0_state`..`t8_final_state` slots; `api-v1` tests
  verify synthetic/replay/injected flows and trace detail retrieval.
- The trace contract is still not fully equivalent to the spec’s “every product
  path, fully unified, fully documented” target; the repo docs still classify
  this as an active convergence area.
- Character compilation/import is strongly implemented and test-backed:
  compilation, activation/bootstrap, canonical package transfer, and real-card
  import tests all pass.
- Public-life/plaza/public-profile are implemented as parallel systems with
  persistence and read models, and representative public-life/plaza tests pass.
- Representative tests run for this audit all passed:
  - `src/control-plane/__tests__/bootstrap.test.ts`
  - `src/control-plane/__tests__/runtime-public-profile-parity.test.ts`
  - `src/server/__tests__/engine-control-plane-debug.test.ts`
  - `src/server/routes/__tests__/soulvai2.test.ts`
  - `src/behavior/state/__tests__/store.test.ts`
  - `src/__tests__/api-v1-routes.test.ts`
  - `src/__tests__/e2e-card-compile-activate-bootstrap.test.ts`
  - `src/__tests__/e2e-real-card-import.test.ts`
  - `src/public-life/__tests__/persistence-flow.test.ts`
  - `src/public-life/__tests__/outing-flow.test.ts`
  - `src/public-life/__tests__/plaza-read-model.test.ts`
- A quick test inventory across `src/public-life/__tests__`,
  `src/card-import/__tests__`, `src/control-plane/__tests__`,
  `src/behavior/state/__tests__`, and `src/server/__tests__` found `580`
  `describe`/`it` blocks, indicating substantial regression coverage around the
  PRD surface area.

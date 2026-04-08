# Soulvai2 Minimal Artifact And Audit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a minimal `soulvai2` product-shell layer for vault/redaction, unified message artifacts, preview/audit entrypoints, and recap log/replay APIs without changing Alan kernel semantics.

**Architecture:** Keep all new behavior in the wrapper/product shell: PG tables, `AlanBotEngine` projections, `/api/v1/*` routes, and backend audit/read-model surfaces. Existing fields like `display_segments`, `artifact_bundle`, and proactive `richPayload` remain intact during rollout; new product behavior is additive and contract-first.

**Tech Stack:** TypeScript, Hono routes, PostgreSQL, existing PG adapter (`AlanBotEngine` / `ClawtiEngine`), Vitest, existing `api-v1` and proactive routes.

---

## Preconditions

Read these first:
- `docs/plans/2026-04-07-soulvai2-minimal-artifact-audit-design.md`
- `docs/INTEGRATION-GUIDE.md`
- `docs/ARCHITECTURE.md`
- `docs/API-REFERENCE.md`

Guardrails:
- Do not move product-shell semantics into the Alan behavior kernel.
- Do not add a second canonical truth source parallel to existing PG truth.
- Do not break existing `display_segments`, `artifact_bundle`, or proactive `richPayload` contracts while adding new fields.
- Do not make the frontend the first consumer of any new contract before the backend/read-model contract is stabilized.

## Task 1: Workspace Vault and Secret Redaction

**Files:**
- Create: `migrations/00x_workspace_vault_secrets.sql`
- Create: `src/storage/pg/workspace-vault-pg.ts`
- Create: `src/storage/pg/__tests__/workspace-vault-pg.test.ts`
- Create: `src/server/secret-redactor.ts`
- Create: `src/server/__tests__/secret-redactor.test.ts`
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/admin.ts`
- Create: `src/server/routes/__tests__/vault-routes.test.ts`

**Step 1: Write failing PG storage tests**

Add tests for:
- create/list/update/delete workspace vault secrets
- encrypted-at-rest behavior (assert plaintext is not stored directly)
- per-workspace isolation

**Step 2: Run storage tests and confirm they fail**

Run:

```bash
npx vitest run src/storage/pg/__tests__/workspace-vault-pg.test.ts
```

Expected:
- FAIL because the vault PG store and table do not exist yet

**Step 3: Add migration and PG storage layer**

Create:
- `migrations/00x_workspace_vault_secrets.sql`
- `src/storage/pg/workspace-vault-pg.ts`

Minimum schema:
- `workspace_key`
- `name`
- `description`
- encrypted secret value
- timestamps

**Step 4: Add failing redaction tests**

Add tests for:
- plain text redaction
- byte/content redaction
- multiple secret values
- no false positive on unrelated text

**Step 5: Run redaction tests and confirm they fail**

Run:

```bash
npx vitest run src/server/__tests__/secret-redactor.test.ts
```

Expected:
- FAIL because the redactor does not exist yet

**Step 6: Implement secret redactor**

Create `src/server/secret-redactor.ts`.

The first cut should support:
- redact text
- redact bytes/stringified payloads
- accept a resolved list of workspace secrets

Do not add sandbox secret injection orchestration in this task.

**Step 7: Add minimal vault routes**

Expose backend-only routes through `api-v1`:
- `GET /api/v1/workspaces/:workspace_key/vault/secrets`
- `POST /api/v1/workspaces/:workspace_key/vault/secrets`
- `PUT /api/v1/workspaces/:workspace_key/vault/secrets/:name`
- `DELETE /api/v1/workspaces/:workspace_key/vault/secrets/:name`

Also wire redaction into:
- debug/export or similar human-facing dump surfaces
- any file/debug read surfaces that can expose secret-bearing text

**Step 8: Run focused tests**

Run:

```bash
npx vitest run \
  src/storage/pg/__tests__/workspace-vault-pg.test.ts \
  src/server/__tests__/secret-redactor.test.ts \
  src/server/routes/__tests__/vault-routes.test.ts
```

Expected:
- PASS

**Step 9: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected:
- PASS

**Step 10: Commit**

```bash
git add \
  migrations/00x_workspace_vault_secrets.sql \
  src/storage/pg/workspace-vault-pg.ts \
  src/storage/pg/__tests__/workspace-vault-pg.test.ts \
  src/server/secret-redactor.ts \
  src/server/__tests__/secret-redactor.test.ts \
  src/server/routes/api-v1.ts \
  src/server/routes/debug.ts \
  src/server/routes/admin.ts \
  src/server/routes/__tests__/vault-routes.test.ts
git commit -m "feat: add workspace vault and secret redaction"
```

## Task 2: Unified `artifacts[]` Envelope for Chat, Proactive, and Picture-Share

**Files:**
- Create: `src/server/artifacts/envelope.ts`
- Create: `src/server/__tests__/artifact-envelope.test.ts`
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/server/routes/proactive.ts`
- Modify: `src/server/routes/shared/pg-chat-routes.ts`
- Modify: `src/storage/pg/proactive-pg.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`
- Modify: `src/server/__tests__/proactive-routes.test.ts`

**Step 1: Write failing envelope tests**

Add tests asserting:
- `display_segments` projects into one additive artifact envelope
- proactive `richPayload.kind='proactive_share'` projects into one additive artifact envelope
- existing legacy fields remain present

**Step 2: Run envelope tests and confirm they fail**

Run:

```bash
npx vitest run src/server/__tests__/artifact-envelope.test.ts
```

Expected:
- FAIL because the additive artifact envelope layer does not exist yet

**Step 3: Implement artifact envelope mapper**

Create `src/server/artifacts/envelope.ts`.

First cut kinds:
- `display_segments`
- `proactive_share`
- `image_share`
- `audit_note`

Keep the envelope additive:
- do not remove `display_segments`
- do not remove `artifact_bundle`
- do not remove proactive `richPayload`

**Step 4: Wire artifact projection into chat/proactive outputs**

Update:
- `src/server/routes/api-v1.ts`
- `src/server/routes/shared/pg-chat-routes.ts`
- `src/server/routes/proactive.ts`
- `src/storage/pg/proactive-pg.ts`

Expose:
- `artifacts?: Soulvai2ArtifactEnvelope[]`

on JSON and streaming done payloads where applicable.

**Step 5: Run route-level regression tests**

Run:

```bash
npx vitest run \
  src/server/__tests__/artifact-envelope.test.ts \
  src/__tests__/api-v1-routes.test.ts \
  src/server/__tests__/proactive-routes.test.ts
```

Expected:
- PASS
- existing field assertions remain green

**Step 6: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected:
- PASS

**Step 7: Commit**

```bash
git add \
  src/server/artifacts/envelope.ts \
  src/server/__tests__/artifact-envelope.test.ts \
  src/server/routes/api-v1.ts \
  src/server/routes/proactive.ts \
  src/server/routes/shared/pg-chat-routes.ts \
  src/storage/pg/proactive-pg.ts \
  src/storage/pg/clawti-engine.ts \
  src/__tests__/api-v1-routes.test.ts \
  src/server/__tests__/proactive-routes.test.ts
git commit -m "feat: add additive soulvai2 artifact envelope"
```

## Task 3: Preview Metadata and Backend Audit/Debug Entry

**Files:**
- Create: `src/storage/pg/preview-audit-pg.ts`
- Create: `src/storage/pg/__tests__/preview-audit-pg.test.ts`
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/api-v1.ts`
- Create: `src/server/routes/__tests__/preview-debug-routes.test.ts`
- Modify: `docs/INTEGRATION-GUIDE.md`
- Modify: `docs/API-REFERENCE.md`

**Step 1: Write failing preview metadata tests**

Add tests for:
- create/read preview metadata records
- link preview records to trace/message ids
- redaction-safe output

**Step 2: Run storage tests and confirm they fail**

Run:

```bash
npx vitest run src/storage/pg/__tests__/preview-audit-pg.test.ts
```

Expected:
- FAIL because preview audit storage does not exist yet

**Step 3: Implement preview audit storage**

Create:
- `src/storage/pg/preview-audit-pg.ts`

Fields:
- `preview_id`
- `workspace_key`
- `source_message_id`
- `source_trace_id`
- `artifact_kind`
- `preview_path` or `preview_url`
- `created_at`

**Step 4: Add backend preview debug endpoints**

Expose:
- `GET /api/v1/debug/previews`
- `GET /api/v1/debug/previews/:preview_id`

These routes should:
- return preview metadata only
- stay redaction-safe
- be backend/debug-facing, not user-facing browser product routes

**Step 5: Update docs**

Document in:
- `docs/INTEGRATION-GUIDE.md`
- `docs/API-REFERENCE.md`

that preview-producing artifacts are queryable from backend audit/debug APIs.

**Step 6: Run route and doc-adjacent regression tests**

Run:

```bash
npx vitest run \
  src/storage/pg/__tests__/preview-audit-pg.test.ts \
  src/server/routes/__tests__/preview-debug-routes.test.ts
```

Expected:
- PASS

Then run:

```bash
npm run typecheck
```

Expected:
- PASS

**Step 7: Commit**

```bash
git add \
  src/storage/pg/preview-audit-pg.ts \
  src/storage/pg/__tests__/preview-audit-pg.test.ts \
  src/server/routes/debug.ts \
  src/server/routes/api-v1.ts \
  src/server/routes/__tests__/preview-debug-routes.test.ts \
  docs/INTEGRATION-GUIDE.md \
  docs/API-REFERENCE.md
git commit -m "feat: add preview audit metadata and debug routes"
```

## Task 4: Recap Log and Replay API

**Files:**
- Create: `migrations/00x_recap_log.sql`
- Create: `src/storage/pg/recap-log-pg.ts`
- Create: `src/storage/pg/__tests__/recap-log-pg.test.ts`
- Modify: `src/server/routes/api-v1.ts`
- Create: `src/server/routes/__tests__/recap-routes.test.ts`
- Modify: `docs/INTEGRATION-GUIDE.md`
- Modify: `docs/API-REFERENCE.md`

**Step 1: Write failing recap storage tests**

Add tests for:
- create recap log entry
- list recap log entries
- fetch one recap entry
- replay recap entry

**Step 2: Run recap storage tests and confirm they fail**

Run:

```bash
npx vitest run src/storage/pg/__tests__/recap-log-pg.test.ts
```

Expected:
- FAIL because recap storage does not exist yet

**Step 3: Implement recap log storage**

Create:
- `migrations/00x_recap_log.sql`
- `src/storage/pg/recap-log-pg.ts`

Fields:
- `recap_id`
- `workspace_key`
- `user_id`
- `source_conversation_id`
- `source_message_ids`
- `source_trace_ids`
- `trigger`
- `recap_text`
- `recap_artifacts`
- `created_at`

**Step 4: Add recap APIs**

Expose:
- `POST /api/v1/recaps`
- `GET /api/v1/recaps`
- `GET /api/v1/recaps/:recap_id`
- `GET /api/v1/recaps/:recap_id/replay`

Replay should return enough structured data for:
- backend audit
- future role recap review
- later UI playback if needed

**Step 5: Run recap route tests**

Run:

```bash
npx vitest run \
  src/storage/pg/__tests__/recap-log-pg.test.ts \
  src/server/routes/__tests__/recap-routes.test.ts
```

Expected:
- PASS

**Step 6: Update docs**

Document recap log and replay APIs in:
- `docs/INTEGRATION-GUIDE.md`
- `docs/API-REFERENCE.md`

**Step 7: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected:
- PASS

**Step 8: Commit**

```bash
git add \
  migrations/00x_recap_log.sql \
  src/storage/pg/recap-log-pg.ts \
  src/storage/pg/__tests__/recap-log-pg.test.ts \
  src/server/routes/api-v1.ts \
  src/server/routes/__tests__/recap-routes.test.ts \
  docs/INTEGRATION-GUIDE.md \
  docs/API-REFERENCE.md
git commit -m "feat: add recap log and replay api"
```

## Final Verification

After all four tasks:

```bash
npm run typecheck
npm run test:contract
npm run verify:soulvai2:release-gate
```

Add focused regressions:

```bash
npx vitest run \
  src/server/routes/__tests__/proactive-routes.test.ts \
  src/server/routes/__tests__/admin.test.ts \
  src/__tests__/api-v1-routes.test.ts
```

Expected:
- all exit `0`

## Recommended Implementation Order

1. Task 1: workspace vault + redaction
2. Task 2: additive `artifacts[]` envelope
3. Task 3: preview audit/debug entry
4. Task 4: recap log + replay API

Reason:

- vault is the highest-value isolated capability
- artifact envelope unifies current shape drift with minimal break risk
- preview and recap both sit naturally on top of artifacts and audit metadata

# Soulvai2 Minimal Artifact And Audit Design

**Goal:** Add the next layer of `soulvai2` product-shell capabilities without large kernel changes: workspace vault, unified message artifacts across chat/proactive/picture, preview/audit entrypoints, and recap log/replay APIs.

**Design Principle:** Prefer one minimal wrapper contract over multiple special cases. Keep Alan behavior kernel semantics unchanged; do product-layer normalization in `AlanBotEngine`, `/api/v1/*`, `soulvai2` callers, and dashboard/backend audit surfaces.

**Reference Direction:** Inspired by LangAlpha's harness approach, but intentionally simplified for `soulvai2`: fewer modes, fewer moving parts, and tests centered on contract stability instead of UI richness.

---

## 1. Scope

This design covers four capabilities:

1. workspace vault + secret redaction
2. unified message artifact envelope for chat / proactive / picture
3. preview URL + backend audit/debug entrypoints
4. recap log + replay API

This design does **not** cover:

- live steering in this phase
- crawler/router expansion
- broad frontend redesign
- planner/kernel semantic changes

## 2. Recommended Approach

### Option A: Minimal Wrapper Retrofit (Recommended)

Keep existing chat/proactive flows and add one small shared artifact/audit contract around them.

Why this is recommended:

- smallest blast radius
- easiest to prove with contract tests
- preserves current Alan kernel boundary
- lets `soulvai2` gradually unify shapes without rewriting message generation

### Option B: Full Message Model Rewrite

Rebuild all chat/proactive/picture outputs around one new canonical message schema immediately.

Why not now:

- too much migration work
- too much UI churn
- higher merge risk
- harder to verify against current production behavior

### Option C: Keep Adding Special Cases

Continue adding separate proactive/image/debug payloads case by case.

Why not:

- this is what is already causing shape drift
- backend, frontend, and audit surfaces keep diverging

## 3. Architecture

The recommended design adds one product-shell layer:

```text
soulvai2 caller / dashboard / api-v1
-> artifact normalization + preview/audit plumbing
-> AlanBotEngine / PG adapter
-> Alan behavior kernel
```

Key boundary rule:

- Alan kernel still returns reply / segments / display_segments / public-life side effects
- wrapper layer turns those into richer user-facing and audit-facing envelopes
- no new planner input or kernel truth source is introduced

## 4. Capability 1: Workspace Vault + Secret Redaction

### Purpose

Allow per-workspace secrets for operator/debug/research flows while preventing secret leakage into model context, file reads, downloads, previews, and audit output.

### Minimal Design

Add a PG-backed workspace vault with:

- `workspace_id`
- `name`
- `description`
- encrypted secret value
- timestamps

Expose product-shell APIs only:

- `GET /api/v1/workspaces/:workspace_id/vault/secrets`
- `POST /api/v1/workspaces/:workspace_id/vault/secrets`
- `PUT /api/v1/workspaces/:workspace_id/vault/secrets/:name`
- `DELETE /api/v1/workspaces/:workspace_id/vault/secrets/:name`
- optional reveal route for privileged debug/admin

Add one redaction utility used by:

- file read/download endpoints
- preview/debug export endpoints
- any model/tool content bridge that can surface secret-bearing text

### Why minimal

- no sandbox secret injection orchestration in phase 1 unless already needed
- no user-facing secret templating system yet

### Validation

- encrypted-at-rest DB tests
- redaction tests for text and bytes
- route auth tests

## 5. Capability 2: Unified Message Artifact Envelope

### Problem

Current `soulvai2` product surfaces still have too many parallel output shapes:

- plain chat reply
- `display_segments`
- `artifact_bundle`
- proactive `richPayload`
- picture/share-specific forms

This makes frontend rendering, audit review, and replay harder than necessary.

### Minimal Design

Do **not** replace existing fields immediately.

Instead, add one wrapper-level additive field:

```ts
type Soulvai2ArtifactEnvelope = {
  kind:
    | 'display_segments'
    | 'proactive_share'
    | 'image_share'
    | 'file_preview'
    | 'audit_note';
  source: 'chat' | 'proactive' | 'debug' | 'public_life';
  payload: Record<string, unknown>;
};
```

And expose:

- `artifacts?: Soulvai2ArtifactEnvelope[]`

on:

- `/soulvai2/chat`
- `/soulvai2/chat/stream`
- `/api/v1/chat/messages`
- `/api/v1/chat/messages/stream`
- proactive read/check surfaces

### Mapping rules

- if `display_segments` exists -> add one `display_segments` artifact
- if proactive `richPayload.kind='proactive_share'` -> add one `proactive_share` artifact
- if picture-style proactive output exists -> map to `image_share`
- existing legacy fields remain during rollout

### Why this is better

- chat/proactive/picture can share one product rendering path
- replay and audit can consume one envelope
- old fields still exist, so migration is low-risk

### Validation

- route contract tests assert `artifacts` exists when source fields exist
- no regression in existing `display_segments` / `richPayload` contracts

## 6. Capability 3: Preview URL + Backend Audit/Debug Entry

### Purpose

Support a backend/operator view of generated artifacts and previews, not only user-facing rendering.

### Minimal Design

Store lightweight preview metadata alongside message or debug export records:

```ts
type PreviewRecord = {
  preview_id: string;
  workspace_key: string;
  source_message_id?: string;
  source_trace_id?: string;
  artifact_kind: string;
  preview_path?: string;
  preview_url?: string;
  created_at: string;
};
```

Add backend APIs:

- `GET /api/v1/debug/previews`
- `GET /api/v1/debug/previews/:preview_id`

Return:

- preview metadata
- linked trace/message ids
- redacted file paths or preview URLs

### Soulvai2 Integration TODO

For `docs/INTEGRATION-GUIDE.md`, backend integration should later note:

- `soulvai2` chat/proactive flows may emit `artifacts[]`
- preview-producing artifacts must be queryable from backend audit/debug APIs
- preview metadata must be redacted-safe and trace-linked

### Validation

- debug route tests
- preview metadata serialization tests
- redaction tests for backend read models

## 7. Capability 4: Recap Log + Replay API

### Purpose

Let `soulvai2` generate recap/review logs that can be replayed and audited later, instead of only storing final recap text.

### Minimal Design

Add a recap log table/read model:

```ts
type RecapLogRecord = {
  recap_id: string;
  workspace_key: string;
  user_id?: string;
  source_conversation_id?: string;
  source_message_ids?: string[];
  source_trace_ids?: string[];
  trigger: 'manual' | 'scheduled' | 'proactive' | 'operator';
  recap_text: string;
  recap_artifacts?: Soulvai2ArtifactEnvelope[];
  created_at: string;
};
```

Add APIs:

- `POST /api/v1/recaps`
- `GET /api/v1/recaps`
- `GET /api/v1/recaps/:recap_id`
- `GET /api/v1/recaps/:recap_id/replay`

Replay endpoint should stream:

- recap metadata
- recap text
- associated artifact envelopes
- optional source references if available

### Why minimal

- no automatic recap summarizer pipeline in phase 1
- first step is storage + replay contract

### Validation

- recap CRUD tests
- replay endpoint tests
- audit/debug export inclusion tests

## 8. Testing Strategy

Keep testing simple and contract-first.

### Required tests

1. Vault:
   - encryption/redaction tests
   - route auth tests
2. Artifact envelope:
   - route JSON/SSE tests
   - proactive payload projection tests
3. Preview/audit:
   - backend route tests
   - redaction tests
4. Recap log/replay:
   - CRUD tests
   - replay tests

### Avoid in this phase

- large UI snapshot suites
- full frontend redesign tests
- end-to-end browser flows for every artifact type

## 9. Rollout Order

Recommended order:

1. vault + secret redaction
2. unified artifact envelope
3. preview metadata + backend audit/debug routes
4. recap log + replay API

Reason:

- vault is isolated and high value
- artifact envelope unblocks the rest
- preview and recap should build on the same artifact contract

## 10. Merge Safety Rules

To keep this simple and safe:

1. additive fields first, destructive cleanup later
2. preserve existing `display_segments`, `artifact_bundle`, and `richPayload` during rollout
3. keep replay/debug clearly marked as synthetic/operator-facing where needed
4. keep all new behavior wrapper-owned, not kernel-owned

## 11. Recommended Next Implementation Package

If implemented next, I recommend this first package:

1. workspace vault + redaction
2. additive `artifacts[]` envelope on chat/proactive outputs
3. one backend preview listing endpoint

That package would deliver the most user-visible and operator-visible value with the least architectural churn.

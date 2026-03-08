# Public-Life SQLite Persistence Design

## Goal

Promote `public-life` from an in-memory object system to a SQLite-backed object truth source while keeping `public-profile` as a projection-only read model.

## Context

The active new-version implementation lives in `/.worktrees/alan-behavior-mvp` and now has a real first-wave vertical slice:

- engine-managed behavior/public-life bridge
- `GET /api/v1/public-profile`
- `GET /api/v1/plaza/read`
- control-plane parity contracts for transitional bootstrap adapters

Current state after first wave:

1. `public-life` records can now be created through a real engine-managed path.
2. `public-profile` and `plaza/read` reflect real `public-life` data.
3. `public-life` storage is still in-memory only.
4. `public-profile` is correctly treated as a read-side projection and should remain that way.

## Product Decision

This phase makes **`public-life` durable** but does **not** introduce a separate persisted `public-profile` truth source.

### Allowed in this phase

- SQLite-backed persistence for `outing_offer`, `dispatch_instance`, `plaza_placement`, and `retelling_hook`
- small schema-level redundancy that improves scope safety and query clarity
- continued coexistence of in-memory and SQLite store implementations for testing

### Not allowed in this phase

- persisting `public-profile` as an independent source of truth
- turning `public-profile` into a cache that can drift from canonical package + scoped `public-life`
- event-sourcing or append-only event logs as the primary storage model
- broad control-plane rewrites unrelated to `public-life` durability

## Recommended Approach

### Approach A: SQLite for `public-life`, projection-only `public-profile` (recommended)

Persist the `public-life` object model in SQLite and keep `public-profile` generated at read time from:

1. canonical package data
2. scoped `public-life` queries

Why this is the right move now:

- it hardens the actual object truth source that replay/query flows depend on
- it preserves spec discipline: `public-profile` remains projection-only
- it supports `character + user` isolation, replay, pending hook queries, and latest-activity derivation
- it avoids creating a second truth source that would later need reconciliation

### Approach B: SQLite for both `public-life` and `public-profile`

Do not choose this now.

Why not now:

- high risk of turning `public-profile` into a stale snapshot or secondary authority
- little payoff relative to the complexity introduced
- pushes the design away from the spec's read-model boundary

### Approach C: event-log persistence first

Do not choose this now.

Why not now:

- over-optimizes for long-term elegance before product-grade durability exists
- increases implementation and review complexity substantially
- does not align with the current “usable, stable object layer first” milestone

## Architecture

### 1. Store interface contract stays stable

Keep `src/public-life/store.ts` as the stable public contract:

- `saveOutingOffer(...)`
- `saveDispatchInstance(...)`
- `savePlazaPlacement(...)`
- `saveRetellingHook(...)`
- `markRetellingHookConsumed(...)`
- `loadForScope(...)`
- `loadPendingRetellingHooks(...)`

Add a SQLite-backed implementation behind the same interface.

This allows:

- engine default wiring to switch to SQLite
- in-memory store to remain available for focused tests
- contract-style test reuse across both backends

### 2. SQLite belongs to the existing Alan DB

Use the existing `memory.sqlite` opened by `src/storage/database.ts`.

Why:

- the repo already standardizes on `better-sqlite3`
- migrations already exist in one place
- the engine already initializes a SQLite DB during startup

This phase should extend that DB with `public-life` tables rather than creating a second SQLite file.

### 3. Data model remains object-oriented

Use separate tables for the separate first-class objects defined by the spec:

1. `public_life_offers`
2. `public_life_dispatch_instances`
3. `public_life_plaza_placements`
4. `public_life_retelling_hooks`

Do not collapse them into one generalized table.

Why:

- replay and query semantics differ by object kind
- the spec explicitly treats them as distinct lifecycle objects
- future debugging and migration are easier with explicit tables

### 4. Scope should be expressed at the storage layer

`character_id + user_id` should be stored directly on all four tables, including placements.

Why this redundancy is worth it:

- queries become simpler and safer
- debug inspection stays readable
- accidental cross-user leakage is harder to introduce
- storage-level scope constraints match the product model directly

This is one of the few places where deliberate denormalization improves system correctness.

## Proposed Schema

### Table: `public_life_offers`

Columns:

- `offer_id TEXT PRIMARY KEY`
- `character_id TEXT NOT NULL`
- `user_id TEXT NOT NULL`
- `offer_type TEXT NOT NULL`
- `status TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- `expires_at TEXT NOT NULL`
- `dispatch_intent TEXT NOT NULL`
- `intent_summary TEXT NOT NULL`
- `candidate_hubs_json TEXT NOT NULL`
- `tone_profile TEXT NOT NULL`
- `user_visible_pitch TEXT NOT NULL`
- `shadow_ref TEXT`
- `public_identity_handle TEXT`

Indexes:

- `(character_id, user_id, created_at DESC)`
- `(character_id, user_id, status, created_at DESC)`

### Table: `public_life_dispatch_instances`

Columns:

- `dispatch_instance_id TEXT PRIMARY KEY`
- `character_id TEXT NOT NULL`
- `user_id TEXT NOT NULL`
- `source_offer_id TEXT NOT NULL`
- `dispatch_type TEXT NOT NULL`
- `status TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- `started_at TEXT`
- `completed_at TEXT`
- `dispatch_intent TEXT NOT NULL`
- `intent_summary TEXT NOT NULL`
- `candidate_hubs_json TEXT NOT NULL`
- `selected_hub TEXT`
- `public_shadow_id TEXT`
- `outcome_level TEXT`
- `primary_outcome_id TEXT`
- `created_from TEXT NOT NULL`

Indexes:

- `(character_id, user_id, created_at DESC)`
- `(character_id, user_id, completed_at DESC)`
- `(character_id, user_id, status, completed_at DESC)`

### Table: `public_life_plaza_placements`

Columns:

- `placement_id TEXT PRIMARY KEY`
- `dispatch_instance_id TEXT NOT NULL`
- `character_id TEXT NOT NULL`
- `user_id TEXT NOT NULL`
- `plaza_id TEXT NOT NULL`
- `visibility_state TEXT NOT NULL`

Indexes:

- `(character_id, user_id, plaza_id)`
- `(dispatch_instance_id)`
- `(character_id, user_id, placement_id)`

### Table: `public_life_retelling_hooks`

Columns:

- `hook_id TEXT PRIMARY KEY`
- `dispatch_instance_id TEXT NOT NULL`
- `character_id TEXT NOT NULL`
- `user_id TEXT NOT NULL`
- `source_type TEXT NOT NULL`
- `retelling_pressure TEXT NOT NULL`
- `tellable_summary TEXT NOT NULL`
- `anchor_summary TEXT NOT NULL`
- `created_at TEXT NOT NULL`
- `consumed INTEGER NOT NULL DEFAULT 0`

Indexes:

- `(character_id, user_id, created_at ASC)`
- `(character_id, user_id, consumed, created_at ASC)`

## Query Semantics

### `loadForScope(characterId, userId)`

Must return all four object kinds for the exact scope.

Rules:

1. no cross-user leakage
2. stable ordering
3. replay-safe ordering for historical reconstruction

Recommended ordering:

- offers: `created_at ASC`
- instances: `created_at ASC`
- placements: deterministic by scope then `placement_id ASC`
- retelling hooks: `created_at ASC`

### `loadPendingRetellingHooks(characterId, userId)`

Must return only unconsumed hooks for the exact scope.

Rules:

1. `consumed = 0`
2. oldest pending hook first (`created_at ASC`)
3. no implicit deletion when consumed

### Latest public activity semantics

The “latest activity” concept used by:

- `public_presence_summary`
- `public_shadow.latest_anchor`

must be based on **activity time**, not raw creation order.

For a completed dispatch instance, the activity timestamp is:

1. `completed_at`
2. else `started_at`
3. else `created_at`

This must be shared logic, not duplicated heuristics.

### `plaza/read`

`plaza/read` should be driven by scoped persisted data.

Rules:

1. scope by `character_id + user_id`
2. only include placements belonging to that scope
3. preserve the existing read-model shape
4. do not expose raw internal tables directly to the API layer

## Engine Wiring

### Default runtime behavior

After the SQLite-backed store is stable:

- `AlanEngine` should default to the SQLite-backed `PublicLifeStore`
- the in-memory implementation should remain available for unit tests and isolated store-contract tests

### What should not change in this phase

- `public-profile` generation remains package-backed + store-backed read projection
- the first-wave behavior/public-life bridge remains narrow and deterministic
- the legacy coordinator pipeline is still not replaced by the new behavior kernel

## Testing Strategy

### 1. Store contract parity

Run the same behavior contract against:

- in-memory store
- SQLite store

Must cover:

- scope isolation
- replay ordering
- placement retrieval
- pending retelling hook retrieval
- mark-consumed semantics

### 2. Engine persistence tests

Add tests proving:

1. one engine instance writes public-life data
2. a fresh engine instance reading the same workspace sees the same data
3. `public-profile` and `plaza/read` continue to work across that restart boundary

### 3. Read-model integrity tests

Keep `public-profile` tests focused on:

- projection-only safety
- latest-activity semantics
- latest-anchor parity
- scope isolation

## Parallelization Model

### Mainline / controller-owned

These should remain single-owner because they affect truth-source wiring:

- `src/storage/database.ts`
- new SQLite-backed `public-life` store implementation
- `src/server/engine.ts`

### Parallel Track A: query and replay hardening

Safe to parallelize after the SQLite store exists:

- replay ordering edge cases
- pending hook query behavior
- activity timestamp helper semantics

### Parallel Track B: API / read-model stabilization

Safe to parallelize after engine default wiring switches to SQLite:

- `public-profile` read contracts
- `plaza/read` contracts
- cross-engine persistence tests

## Acceptance Gates

### Gate 1: Store correctness

1. SQLite-backed store passes the same core contract as the in-memory store.
2. `character + user` isolation is preserved.
3. pending hook consumption remains replay-safe.

### Gate 2: Engine durability

1. engine default path uses SQLite-backed `PublicLifeStore`
2. bridge-written data survives engine recreation
3. existing public APIs reflect persisted data without helper seeding

### Gate 3: Projection discipline

1. `public-profile` remains projection-only
2. `public_presence_summary` and `public_shadow.latest_anchor` use shared latest-activity semantics
3. no second truth source for public profile appears

## Non-Goals For This Slice

- persistent `public-profile` snapshots
- event sourcing
- global plaza ranking or feed aggregation
- final control-plane object unification

## Recommended Second-Wave Order

1. add failing SQLite store contract tests
2. implement SQLite-backed `PublicLifeStore`
3. switch engine default wiring to SQLite
4. add restart/persistence API tests
5. tighten replay/latest-activity query contracts

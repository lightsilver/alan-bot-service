# Public-Life / Profile / API Closure Design

## Goal

Make the new-version `public-life -> public-profile -> api-v1` path genuinely usable before doing larger control-plane cleanup.

## Context

The active new-version code lives in `/.worktrees/alan-behavior-mvp` and follows `docs/debug/specs/alan-behavior-engine-dev-spec.md`, especially:

- control-plane hardening (`13.9`)
- creator-twin public profile read model (`13.10`)
- canonical package bootstrap (`13.11`)
- public life / plaza / retelling contracts (`14.x`)

Current code already provides:

- a frozen-ish behavior kernel under `src/behavior/*`
- control-plane objects under `src/control-plane/*`
- public-life object model under `src/public-life/*`
- public-profile projection under `src/public-profile/*`
- read APIs at `GET /api/v1/public-profile` and `GET /api/v1/plaza/read`

## Verified Constraints

1. The new behavior kernel is **not** the same thing as the current legacy `engine.run()` pipeline.
2. `public-profile` and `plaza/read` already expose read surfaces, but they mainly depend on seeded or helper-written store data.
3. `public-life` and `public-profile` currently use in-memory stores, so semantics are present but durability is still transitional.
4. Control-plane hardening is partially real, but `RuntimeBootstrapSource` is not yet the runtime/public-profile shared object used by the real path.

## Product Decision

This phase optimizes for **usable vertical closure**, not maximum architectural purity.

Allowed for this phase:

- a small amount of adapter duplication between runtime bootstrap, public-profile bootstrap, and debug summaries
- a temporary engine-managed bridge path that exercises the new behavior/public-life stack without replacing the legacy coordinator pipeline

Not allowed for this phase:

- inventing a second hidden truth source for profile or plaza data
- exposing raw prompts, runtime-private state, or full plaza internals through public profile
- large speculative control-plane rewrites before the public-life/profile/API loop is real

## Recommended Approach

### Approach A: Narrow behavior-to-public-life bridge (recommended)

Add a minimal engine-managed bridge path that uses the new behavior runtime state, event processor, planner, and public-life orchestration to create real `outing_offer` / `dispatch_instance` / `retelling_hook` records. Keep the existing read APIs stable and let them reflect those real records.

Why this is the right move now:

- it creates a real end-to-end chain without forcing an immediate `engine.run()` rewrite
- it keeps the new kernel as a parallel system, which matches spec section `3` and `13.9`
- it gives public-profile and plaza APIs real backing data instead of test-only seeding
- it lowers merge risk because it concentrates risky changes in a small set of files

### Approach B: Full `engine.run()` migration first

Replace or heavily rewrite `engine.run()` so the new behavior kernel becomes the main reply path before public-life/profile work continues.

Why not now:

- too much shared-state risk in `src/server/engine.ts`
- expands scope from “public-life/profile/API closure” to “full runtime replacement”
- would delay validation of the read-side surfaces the user actually wants first

### Approach C: Massive multi-branch parallelism immediately

Split runtime, control-plane, public-life, profile, and API all at once across multiple sessions.

Why not now:

- too many collisions in `src/server/engine.ts`, `src/server/routes/api-v1.ts`, and shared bootstrap semantics
- increases review cost before the vertical slice has stabilized

## Architecture

### 1. Phase-0 bridge path

Add a minimal engine-level bridge that:

1. loads or creates the new behavior runtime state
2. resolves one pending `retelling_hook` for the same `character + user` scope if present
3. processes a supplied behavior event through `processIncomingEvent(...)`
4. persists the updated runtime state
5. runs `planReplyBehavior(...)`
6. materializes public-life side effects when `outing_offer_blueprint.enabled === true`
7. marks a pending retelling hook consumed when planner bookkeeping says so
8. returns a compact summary for testing and internal orchestration verification

This bridge is intentionally narrow. It is not the final replacement for the legacy pipeline.

### 2. Internal trigger surface

Add a temporary internal/admin trigger surface for the new bridge so the vertical slice can be exercised without pretending the legacy chat route already uses the new kernel.

This route should be clearly internal and deterministic. It exists to:

- validate the write chain
- back API contract tests with real data creation
- avoid prematurely overloading `engine.run()`

### 3. Stable read surfaces

Keep these stable:

- `GET /api/v1/public-profile`
- `GET /api/v1/plaza/read`

But require them to reflect **store-backed real public-life data** created by the bridge path, not only ad-hoc seeding helpers.

### 4. Control-plane discipline during closure

Do not attempt to eliminate all adapter duplication in this slice.

Instead, require:

1. runtime bootstrap
2. public-profile bootstrap
3. control-plane debug summary

to agree on key semantic fields through contract tests.

## Parallelization Model

### Mainline work (single-owner / controller-owned)

These should stay under one owner because they are collision-heavy:

- `src/server/engine.ts`
- `src/server/routes/api-v1.ts`
- any new internal bridge method or route wiring

### Parallel Track A: public-life storage and replay hardening

Scope:

- `src/public-life/*`

Goal:

- keep `character + user` scope correct
- preserve replay ordering
- preserve pending-hook consumption semantics

### Parallel Track B: public-profile read-model stabilization

Scope:

- `src/public-profile/*`

Goal:

- ensure `presence_summary` and `public_shadow.latest_anchor` are derived only from scoped public-life data
- preserve projection-only safety guarantees

### Parallel Track C: API contract tightening

Scope:

- `src/__tests__/api-v1-routes.test.ts`

Goal:

- freeze route behavior after the bridge path exists
- cover empty state, scoped state, and recent-activity cases

## Acceptance Gates

### Phase 0 gate

All of the following must be true:

1. a real engine-managed bridge call creates scoped public-life records
2. `GET /api/v1/public-profile?user_id=...` reflects those records via `public_presence_summary`
3. `GET /api/v1/plaza/read?user_id=...` returns the scoped plaza view derived from those records

### Phase 1 gate

1. planner retelling consumption works against real pending-hook store state
2. `public_shadow.latest_anchor` and `public_presence_summary` agree on the latest scoped activity
3. route contracts cover empty, active, and multi-user separation cases

### Phase 2 gate

1. runtime bootstrap, public-profile bootstrap, and debug summaries stay semantically aligned
2. remaining adapter duplication is documented and bounded

## Non-Goals For This Slice

- replacing the legacy coordinator pipeline with the new behavior kernel
- full durable production storage for every public-life object
- final control-plane object unification
- public write APIs for end users

## Review Rules

Any implementation in this slice should be rejected if it:

1. introduces a second untracked truth source for public profile data
2. bypasses scoped store reads when deriving `public_presence_summary` or `public_shadow`
3. rewrites `engine.run()` in the name of “cleanliness” without direct closure value
4. hides semantic drift behind similar-looking debug summaries

## Recommended First Wave

1. add failing tests for a real bridge-driven write chain
2. implement the engine bridge and internal trigger surface
3. bind read surfaces to real bridge-written data in tests
4. add control-plane parity tests to prevent silent drift

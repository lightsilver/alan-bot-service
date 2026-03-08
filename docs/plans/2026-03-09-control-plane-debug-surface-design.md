# Control-Plane Debug Surface Design

## Goal

Turn the current engine-level control-plane debug helpers into a formal internal debug surface that exposes runtime-path, public-profile-path, and cross-path comparison views without introducing a second truth source.

## Context

After the previous waves, the new-version worktree now has:

- a shared control-plane bootstrap resolver
- runtime bootstrap consuming the shared bootstrap flow
- public-profile bootstrap consuming the shared bootstrap flow
- debug summary generation consuming the shared bootstrap flow
- parity tests proving the key upstream semantics are aligned

Current gap:

- the shared control-plane truth path is still primarily visible through engine-local helpers
- there is no small, stable, internal route family dedicated to inspecting control-plane/bootstrap state
- existing `debug/export` and route surfaces do not provide a focused “what upstream truth produced this path?” API

## Product Decision

This phase adds a **formal internal debug surface** only.

Allowed in this phase:

- new internal read-only debug routes under the existing debug route family
- `api-v1` debug forwarding for those routes
- a compact compare view for runtime vs public-profile bootstrap summaries

Not allowed in this phase:

- public-facing UI work
- widening the public API surface beyond the existing debug family
- exposing raw prompts, full canonical package payloads, or runtime-private state dumps
- creating new parallel resolution logic just for the debug routes

## Recommended Approach

### Approach A: Add focused control-plane debug routes under the existing debug family (recommended)

Add three route groups:

1. `GET /debug/control-plane/runtime`
2. `GET /debug/control-plane/public-profile`
3. `GET /debug/control-plane/compare`

Then expose them through `api-v1` debug forwarding:

1. `GET /api/v1/debug/control-plane/runtime`
2. `GET /api/v1/debug/control-plane/public-profile`
3. `GET /api/v1/debug/control-plane/compare`

Why this is the right move now:

- leverages the shared bootstrap flow that already exists
- keeps the routes internal and read-only
- creates a stable observability contract for future tooling without pulling UI into the same slice
- makes runtime/public-profile drift visible without inventing a new truth source

### Approach B: Only enrich `debug/export`

Do not choose this now.

Why not now:

- too coarse for normal debugging
- poor fit for iterative inspection
- hard to turn into a stable tooling contract later

### Approach C: Keep using only engine-local helpers

Do not choose this now.

Why not now:

- leaves the debug surface informal
- makes future tooling, scripts, or UI integration re-solve the same path again
- fails to complete the intended debug-surface hardening step

## Route Design

### 1. `GET /debug/control-plane/runtime`

Purpose:

- inspect the runtime path's shared bootstrap result

Inputs:

- `user_id` (required)
- `session_id` (required)
- `domain_profile` (required)

Output:

- request summary
- runtime bootstrap summary
- activation readiness summary

### 2. `GET /debug/control-plane/public-profile`

Purpose:

- inspect the public-profile path's shared bootstrap result

Inputs:

- no required query params
- optional query params may be added later only if they map to existing public-profile request specialization

Output:

- request summary
- public-profile bootstrap summary
- activation readiness summary

### 3. `GET /debug/control-plane/compare`

Purpose:

- compare runtime bootstrap and public-profile bootstrap on the key upstream fields that should not silently drift

Inputs:

- same required runtime query params as `/debug/control-plane/runtime`

Output:

- runtime summary
- public-profile summary
- `matches: boolean`
- `differences: string[]`

The compare output is intentionally small. It is not a general-purpose diff engine.

## Response Shape

Use the same envelope pattern used by `api-v1` debug routes:

- `ok`
- `data`
- `error`

Inside `data`, use a stable shape:

- `path_kind`
- `request`
- `bootstrap`

For compare:

- `runtime`
- `public_profile`
- `comparison`

## Data Exposure Rules

Allowed:

- `source_id`
- `package_class`
- `runtime_domain_profile`
- `relationship_seed`
- `boundary_profile`
- `warnings`
- activation readiness summary
- minimal external identity summary such as `handle`

Not allowed:

- raw prompt fragments
- full canonical package content
- runtime state body
- markdown source assets
- API keys / secrets
- full external identity payloads when not needed for control-plane understanding

## Error Handling

### Runtime route

If any required runtime query params are missing, return `400`.

### Public-profile route

Default to the configured public-profile path; do not require runtime query params.

### Compare route

Require the runtime query params and return `400` when they are missing.

All errors should stay consistent with the existing debug/api-v1 error style.

## Compare Semantics

The compare route should only report differences for the agreed key fields:

- `package_class`
- `runtime_domain_profile`
- `relationship_seed`
- `boundary_profile`
- `external_agent_identity.handle`

The compare view exists to accelerate review and debugging, not to become a second inference layer.

## Implementation Principles

1. Routes must call the existing engine/shared-bootstrap path rather than re-resolving bootstrap data separately.
2. Debug comparison should be a pure function over two summaries.
3. `api-v1` should only forward, not reinterpret.
4. The routes remain internal/debug-facing in this phase; UI is explicitly out of scope.

## Parallelization Model

### Mainline / controller-owned

These should stay single-owner:

- `src/server/routes/debug.ts`
- `src/server/routes/api-v1.ts`
- `src/server/engine.ts`
- small control-plane compare helpers if introduced

### Supporting tests

Can evolve alongside the mainline but should follow route-shape decisions:

- `src/server/__tests__/engine-control-plane-debug.test.ts`
- `src/__tests__/api-v1-routes.test.ts`
- control-plane parity tests if the compare output uses them

## Acceptance Gates

### Gate 1: Route availability

1. runtime control-plane route works
2. public-profile control-plane route works
3. compare route works
4. `api-v1` forwards all three correctly

### Gate 2: Truth-source discipline

1. all three routes consume the shared bootstrap flow
2. no route invents a second resolution path
3. compare output reflects actual route summaries, not a synthetic approximation

### Gate 3: Safety and stability

1. only minimal allowed fields are exposed
2. route contracts and typecheck pass
3. existing debug behavior does not regress

## Non-Goals For This Slice

- console UI for control-plane debug
- full package inspection endpoints
- broader export redesign
- mailbox/debug integration
- replacing existing `debug/export`

## Recommended Order

1. write failing route/forwarding tests
2. add route handlers in `debug.ts`
3. add forwarding in `api-v1.ts`
4. add compare helper and tests
5. run focused verification

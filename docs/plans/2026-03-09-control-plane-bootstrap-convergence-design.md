# Control-Plane Bootstrap Convergence Design

## Goal

Converge Alan's runtime bootstrap, public-profile bootstrap, and control-plane debug summary onto one real shared upstream object flow centered on `RuntimeBootstrapSource`.

## Context

After the first two waves, the new-version worktree now has:

- a real behavior/public-life bridge
- `public-life` persisted in SQLite
- `public-profile` and `plaza/read` backed by real persisted data
- control-plane vocabulary and parity tests already present

Current problem:

- the control-plane concepts exist, but the real runtime/public-profile/debug paths still consume them through partially separate wrappers
- `RuntimeBootstrapSource` exists as a type but is not yet the canonical shared object used by all real paths
- `WorkspaceBackedControlPlaneArtifacts` still acts as a transitional parallel aggregation object

## Product Decision

This phase prioritizes **object convergence**, not new user-facing capabilities.

Allowed in this phase:

- introducing a shared bootstrap resolver module
- keeping thin request-level adapters for runtime vs public-profile needs
- temporarily preserving some wrappers if they become shallow pass-throughs

Not allowed in this phase:

- changing public API shapes
- changing `public-life` object semantics
- large debug-surface expansion
- opportunistic refactors unrelated to upstream truth-source convergence

## Recommended Approach

### Approach A: Shared bootstrap resolver with thin path-specific request adapters (recommended)

Create one real control-plane bootstrap resolver that:

1. resolves package source
2. resolves policy output
3. resolves activation inputs
4. returns a shared `RuntimeBootstrapSource`
5. optionally derives downstream artifacts such as canonical package + activation readiness

Why this is the right move now:

- matches the spec's intended control-plane hierarchy
- removes the biggest remaining source of path drift
- keeps request-level specialization while preventing resolution-level divergence
- gives future product surfaces one upstream truth path to reuse

### Approach B: Inline convergence inside existing runtime/public-profile modules

Do not choose this now.

Why not now:

- leaves truth-source assembly distributed across multiple files
- makes later debug and future feature work harder to reason about
- does not give the architecture a clear control-plane entrypoint

### Approach C: Expand debug/internal routes first

Do not choose this now.

Why not now:

- increases surface area before upstream object convergence is complete
- risks freezing a debug API over transitional semantics instead of final semantics

## Architecture

### 1. Object layers

The upstream control-plane flow should be explicit and ordered:

1. `PackageSourceRequest`
2. `ResolvedPackageSource`
3. `PolicyResolutionOutput`
4. `ActivationInputSource`
5. `RuntimeBootstrapSource`

Then, and only then, derive downstream artifacts such as:

- canonical package
- activation readiness
- runtime bootstrap package input
- public-profile package input

### 2. Request-level specialization remains allowed

Runtime and public-profile paths may still differ at the **request** layer:

- runtime may request `standard_character`
- public-profile may request `creator_twin`
- public-profile may attach `external_agent_identity`
- runtime/public-profile may request different domain profiles

But once the request is defined, the **resolution** steps must go through the same shared resolver.

### 3. Shared resolver responsibilities

The new resolver module should own:

- package source resolution
- policy output resolution
- activation input resolution from policy output
- assembly of `RuntimeBootstrapSource`
- derivation of downstream package/activation artifacts from that shared source

### 4. Existing transitional wrapper should shrink or disappear

`WorkspaceBackedControlPlaneArtifacts` should no longer remain the primary conceptual object.

Preferred end state:

- `RuntimeBootstrapSource` = shared upstream truth object
- downstream artifact type = optional helper for compiled package + readiness

If a wrapper remains, it should clearly be a downstream artifact derived from `RuntimeBootstrapSource`, not a parallel upstream object model.

### 5. Debug summary should consume real path outputs

The control-plane debug summary should be built from:

- the same `RuntimeBootstrapSource` used by the path
- the same activation readiness derived from the path

It must not assemble a “similar-looking” summary from separate ad-hoc pieces.

## Concrete Path Changes

### Runtime path

Current path:

- `workspace-backed-store` partially assembles source / policy / activation / package

Target path:

- runtime store requests a shared `RuntimeBootstrapSource`
- downstream package compilation / readiness is derived from that source
- runtime bootstrap consumes the derived package artifact, not ad-hoc assembled inputs

### Public-profile path

Current path:

- `public-profile/source.ts` resolves package source separately
- engine public-profile path uses runtime-like bootstrap logic with some specialization

Target path:

- public-profile path creates a public-profile-specific `PackageSourceRequest`
- shared resolver produces `RuntimeBootstrapSource`
- package projection is derived from the same shared object flow

### Debug path

Current path:

- engine debug accessors use real paths, but summary assembly is still a separate consumer concern

Target path:

- debug accessors explicitly expose the results of the shared bootstrap flow
- summary is downstream-only and path-faithful

## Testing Strategy

### 1. Resolver contract tests

Add tests proving the shared resolver:

- preserves request-level specialization
- produces stable source / policy / activation objects
- assembles `RuntimeBootstrapSource` consistently

### 2. Path convergence tests

Add tests proving:

- runtime path and public-profile path now consume the same upstream resolver family
- debug summary reflects those same resolved objects

### 3. Regression tests

Preserve green behavior for:

- engine runtime bootstrap
n- public-profile API routes
- control-plane parity tests
- existing debug accessors

## Parallelization Model

### Mainline / controller-owned

These must stay single-owner because they define the actual convergence:

- `src/control-plane/*` shared bootstrap resolver work
- `src/behavior/runtime/workspace-backed-store.ts`
- `src/public-profile/source.ts`
- `src/server/engine.ts`

### Supporting tests

These can be adjusted alongside mainline work but should not lead it:

- `src/control-plane/__tests__/*`
- `src/server/__tests__/engine-control-plane-debug.test.ts`
- `src/__tests__/api-v1-routes.test.ts`

## Acceptance Gates

### Gate 1: Shared object truth

1. `RuntimeBootstrapSource` is used by real runtime/public-profile bootstrap code.
2. no path assembles a parallel upstream truth object outside the shared resolver.

### Gate 2: Path parity

1. runtime path, public-profile path, and debug summary agree on key fields:
   - `package_class`
   - `runtime_domain_profile`
   - `relationship_seed`
   - `boundary_profile`
   - external identity exposure rules

### Gate 3: No outward regressions

1. `public-profile` route shape remains stable
2. engine runtime tests remain green
3. debug accessors remain green

## Non-Goals For This Slice

- new public APIs
- mailbox implementation
- public-shadow feature expansion
- replacing the legacy coordinator pipeline
- broad debug route redesign

## Recommended Third-Wave Order

1. add failing shared bootstrap resolver tests
2. introduce the shared control-plane bootstrap resolver
3. migrate runtime path to consume it
4. migrate public-profile path to consume it
5. migrate debug summary generation to consume it
6. tighten parity contracts and run focused verification

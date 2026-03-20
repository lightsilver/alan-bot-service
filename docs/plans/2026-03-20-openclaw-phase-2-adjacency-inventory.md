# OpenClaw Phase 2 Adjacency Inventory

## Purpose

Classify the currently modified runtime surfaces around the OpenClaw control
plane so Phase 2 can focus on real task-lock ownership instead of absorbing
Phase 1 residue or later-phase executor/worktree work.

## Headline

As of 2026-03-21, the current runtime worktree shows:

1. substantial Phase 1 coordination work already landed in `cli-bridge`
2. executor lifecycle and worktree groundwork for later phases
3. Phase 2 behavior described in tests but not yet fully implemented in runtime

That means the current modified runtime contains very little true Phase 2 code
already in place. The main Phase 2 ownership still needs to be added in
`cli-bridge/workflow-store.js` and `cli-bridge/workflow-router.js`.

## Classification Rules

- `True Phase 2`: directly implements task lock state, unlock rules, or stale
  recovery
- `Phase 1 residue`: belongs to coordination injection, status vocabulary, or
  structured completion contract
- `Later-phase adjacency`: useful dependency for later phases, but not owned by
  Phase 2
- `Out of scope`: modified runtime that should not be treated as this upgrade's
  control-plane truth

## Runtime Inventory

| Runtime surface | Current modified behavior | Classification | Why it is not Phase 2 owned by default | Phase 2 action |
| --- | --- | --- | --- | --- |
| `cli-bridge/workflow-coordination.js` | Builds the coordination object, status vocabulary, escalation, and completion contract | Phase 1 residue | It standardizes ownership language but does not persist active locks or stale recovery state | Reuse its ownership fields; do not move lock truth into this file |
| `cli-bridge/workflow-adapters.js` | Injects coordination into CLI dispatch and passes deterministic managed session ids for leased executors | Mixed: Phase 1 residue + later-phase adjacency | Coordination injection is Phase 1; deterministic managed session ids belong to executor lifecycle/worktree work | Keep adapter thin; let Phase 2 consume returned session ids instead of inventing adapter-local lock state |
| `cli-bridge/workflow-store.js` | Current runtime diff adds `pending_input` and `completion_payload`, but no lock columns/helpers yet | Phase 1 residue in current diff; primary Phase 2 seam | Tests already expect `locked_by`, `lock_session_id`, and `locked_at`, but runtime store does not yet persist them | Phase 2 should add migration + round-trip + lock query helpers here |
| `cli-bridge/workflow-router.js` | Current runtime diff adds coordination dispatch, human-status handling, completion payload logging, and lifecycle cleanup hooks | Mostly Phase 1 residue with phase 3/lifecycle adjacency | The file is the right seam for Phase 2, but the current implementation still lacks dispatch lock acquisition, unlock, and `recover-stale-locks` routes | Phase 2 should implement lock acquisition/release, unlock denial, stale recovery, and lock events here |
| `cli-bridge/workflow-executor-lifecycle.js` | Normalizes leased executors, tracks `owner_workflow_id`, manages `managed_session_id`, TTL release, and cleanup | Later-phase adjacency | It provides explicit liveness inputs useful for Phase 2, but its primary ownership is leased executor lifecycle and cleanup | Consume it as a liveness oracle; do not turn Phase 2 into leased executor management |
| `cli-bridge/server.js` | Wires the lifecycle manager and background leased-executor reaper | Later-phase adjacency | This is runtime plumbing for executor lifecycle, not task-lock semantics | Only touch if Phase 2 needs a small liveness hook, not new board/worktree behavior |
| `openclaw-orchestrator/src/worker-host/dispatch-service.ts` | Starts worker runs and tracks tmux-backed execution | Later-phase adjacency | This is burst executor orchestration, not task lock truth inside `cli-bridge` | Leave to Phase 3 |
| `openclaw-orchestrator/src/worker-host/workspace-manager.ts` | Creates detached git worktrees/workspaces per run | Later-phase adjacency | Worktree isolation is explicitly Phase 3 scope | Leave to Phase 3 |
| `alan/src/server/**`, `alan/src/storage/**`, `alan/src/control-plane/**` | Large active runtime churn in Alan product/kernel surfaces | Out of scope unless duplicating workflow truth | The OpenClaw upgrade requires `cli-bridge` to stay the only workflow/task/executor source of truth; Alan runtime work is not Phase 2 by default | Treat as non-Phase-2 unless a later review finds a shadow registry or competing lock state |

## What Is Actually True Phase 2 Right Now

Observed true Phase 2 runtime already landed in modified files:

1. none yet at the control-plane runtime layer

Observed Phase 2 intent already present:

1. `cli-bridge/test/workflow-store.test.js` expects persisted lock metadata
2. `cli-bridge/test/workflow-router.test.js` expects dispatch lock acquisition
   and healthy-owner unlock refusal
3. `cli-bridge/test/workflow-e2e.test.js` expects stale recovery gated by
   executor/session liveness

The tests are ahead of the runtime. Phase 2 should implement to that shape
instead of broadening scope.

## Phase 1 Residue To Normalize Before Or During Phase 2

1. protocol-version drift:
   docs/design currently point at `openclaw.coordination.v1`, while the runtime
   helper currently emits `openclaw.phase1.coordination.v1`
2. transitional human status alias:
   `working` is still accepted even though the canonical Phase 1 vocabulary says
   `in_progress`
3. task ownership is described in coordination metadata, but not yet enforced in
   the workflow store/router

These are valid cleanup items around Phase 2, but they should not be mistaken
for Phase 2's main deliverable.

## Recommended Phase 2 Write Boundary

Phase 2 should concentrate runtime changes in:

1. `cli-bridge/workflow-store.js`
2. `cli-bridge/workflow-router.js`
3. `cli-bridge/test/workflow-store.test.js`
4. `cli-bridge/test/workflow-router.test.js`
5. `cli-bridge/test/workflow-e2e.test.js`

Optional small supporting touch:

1. `cli-bridge/workflow-executor-lifecycle.js`

Everything else should be treated as dependency context, later-phase work, or
out-of-scope residue unless a concrete lock/recovery requirement proves
otherwise.

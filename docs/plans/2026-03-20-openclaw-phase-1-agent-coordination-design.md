# OpenClaw Phase 1 Agent Coordination Design

## Goal

Define the minimum doc and design contract needed to execute Phase 1 of the
OpenClaw multi-agent control-plane upgrade without inventing a second runtime.

Phase 1 is protocol-first. It does not add task locks, leased executor cleanup,
or an operator board yet. It standardizes how orchestrated agents receive work,
report progress, escalate blockers, and return structured results.

## Scope Freeze

Phase 1 owns four things:

1. canonical coordination protocol
2. dispatch-time protocol injection
3. structured status vocabulary
4. structured completion payload expectations

Phase 1 does not own:

1. task lock state
2. stale lock recovery
3. worktree-backed leased executor behavior
4. operator board materialization

## Control-Plane Decision

`cli-bridge` is the single control plane for the OpenClaw multi-agent upgrade.

That means:

1. workflow truth lives in `cli-bridge`
2. task truth lives in `cli-bridge`
3. executor truth lives in `cli-bridge`
4. Phase 1 protocol truth lives in `cli-bridge`

`Alan` participates as a workload surface and result producer. It must not grow a
parallel agent registry, workflow store, or protocol definition.

Canonical Phase 1 versioning and vocabulary are:

- protocol version: `openclaw.coordination.v1`
- agent-facing statuses: `acknowledged`, `in_progress`, `blocked`, `done`,
  `failed`
- terminal result contract: `summary` required; `changed_files`, `artifacts`,
  `tests_run`, `risks`, `notes` standardized as optional fields

## Phase 1 Doc Gaps

The required planning inputs already define the product contract, but the
execution-facing docs were missing three statements:

1. `alan/docs` did not explicitly say that OpenClaw orchestration authority sits
   in `cli-bridge`
2. there was no self-contained Phase 1 protocol design under `cli-bridge/docs`
3. there was no verification note describing current gaps versus intended Phase 1
   implementation behavior

## Recommended Approach

### Option A: Prompt-Only Protocol Injection

Inject a prose block into every dispatched message and rely on transcript parsing.

Pros:

- fastest to wire

Cons:

- brittle
- hard to inspect programmatically
- encourages prompt drift across executors

### Option B: Structured Metadata Only

Attach machine-readable protocol metadata and avoid any prompt-layer contract.

Pros:

- cleanest control-plane semantics
- easy to validate

Cons:

- not every current executor consumes structured metadata directly
- humans and CLI agents still benefit from an explicit textual contract

### Option C: Dual-Layer Protocol Injection

Attach one canonical structured coordination payload and derive a stable
human-readable coordination block from the same source.

Pros:

- preserves one source of truth
- works for current CLI, bot, and human-supervised flows
- leaves room to shrink prompt text later

Cons:

- requires adapter discipline to keep text and metadata aligned

Recommendation: Option C.

## Design

### 1. Canonical Dispatch Contract

Every orchestrated task should carry one coordination context with:

- protocol version
- workflow id
- task id
- executor id
- executor role or class
- task objective
- declared write scope if provided
- escalation path
- completion contract summary

Recommended ownership payload:

```json
{
  "workflow_id": "wf-123",
  "task_id": "task-456",
  "executor_id": "exec-789",
  "executor_role": "coder"
}
```

The structured payload is the canonical contract. Any prompt or hook text is a
rendered view of that payload, not an independent document.

### 2. Canonical Status Vocabulary

Phase 1 standardizes the agent-facing vocabulary to:

- `acknowledged`
- `in_progress`
- `blocked`
- `done`
- `failed`

`cli-bridge` may continue to map those onto internal workflow task states such as
`running`, `pending_input`, `done`, and `failed`. Transitional aliases like
`working` are compatibility shims, not canonical Phase 1 vocabulary.

### 3. Escalation Contract

A blocked agent must report:

- `status: "blocked"`
- a short blocker summary
- the missing dependency, approval, or decision
- whether the task is safe to retry after the blocker is resolved

Phase 1 only standardizes the report shape and path. Automated stale recovery and
reassignment wait for Phase 2.

### 4. Completion Contract

A completed or failed task should be able to return:

- `summary`
- `changed_files`
- `artifacts`
- `tests_run`
- `risks`
- `notes`

Only `summary` and terminal status are required in Phase 1. The other fields are
optional but standardized so downstream workflow stages do not need transcript
parsing to consume results.

Example terminal payload:

```json
{
  "status": "done",
  "completion": {
    "summary": "Added the Phase 1 coordination protocol docs.",
    "changed_files": [
      "alan/docs/ARCHITECTURE.md",
      "cli-bridge/docs/plans/2026-03-20-agent-coordination-protocol-design.md"
    ],
    "artifacts": [],
    "tests_run": [],
    "risks": [],
    "notes": []
  }
}
```

### 5. Alan Boundary

`Alan` docs only need to promise that OpenClaw orchestration work uses the
`cli-bridge` protocol contract. `Alan` does not need to duplicate adapter-level
status mapping or callback path details.

## Exit Criteria

Phase 1 is doc-complete when:

1. `alan/docs` explicitly points orchestration authority to `cli-bridge`
2. the protocol design is self-contained under `cli-bridge/docs/plans`
3. implementation-facing docs identify the router/adapter/store touchpoints
4. verification notes distinguish current behavior, deferred work, and residual
   risk

## Deferred Work

Deferred to later phases:

1. task ownership locks
2. stale lock recovery
3. liveness-aware cleanup
4. worktree-backed leased coding executors
5. board and operator intervention UI

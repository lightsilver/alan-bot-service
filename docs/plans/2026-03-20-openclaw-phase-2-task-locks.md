# OpenClaw Phase 2 Task Locks And Stale Recovery

## Goal

Make workflow task ownership explicit, auditable, and recoverable inside
`cli-bridge` so the control plane can prevent silent double execution and safely
reclaim abandoned work.

Phase 2 is the first phase that turns ownership from protocol language into
runtime state. Phase 1 standardized how agents talk about ownership. Phase 2
makes the store and router enforce it.

## Current Gap Snapshot

The current repo state already contains substantial Phase 1 work:

1. canonical coordination metadata is injected at dispatch time
2. structured completion payloads are normalized and persisted
3. human-supervised tasks map into the same workflow status surface

But the active runtime still does not fully implement the ownership contract the
new tests describe:

1. `cli-bridge/workflow-store.js` does not yet persist `locked_by`,
   `lock_session_id`, or `locked_at`
2. `cli-bridge/workflow-router.js` does not yet acquire an ownership lock during
   dispatch
3. manual unlock and stale-lock recovery routes are not yet present
4. liveness-aware recovery is described by tests, but not enforced by runtime

The main partial dependency already present is explicit executor/session
lifecycle metadata (`owner_workflow_id`, `managed_session_id`, lease state). That
metadata is useful for liveness checks, but it does not itself implement task
locks.

## Scope Freeze

Phase 2 owns:

1. task lock metadata on workflow tasks
2. dispatch-time lock acquisition
3. safe unlock criteria
4. stale-lock recovery
5. control-plane event/audit visibility for lock changes
6. dependency-driven automatic unblock on task completion

Phase 2 does not own:

1. leased executor creation
2. worktree provisioning or cleanup
3. board/operator UI materialization
4. autonomous reassignment policy beyond explicit unlock/recovery
5. agent-to-agent direct messaging (deferred; all coordination flows through
   the control plane)

## Failing Plan Checklist

Before Phase 2 is complete, the runtime must answer all of the following:

1. who is the active owner of a dispatched task?
2. when was that lock acquired?
3. what session or liveness handle proves the owner is still active?
4. what exact conditions allow manual unlock?
5. what exact conditions allow stale-lock recovery?
6. when a task completes, are downstream dependent tasks automatically unblocked?

## Runtime State Model

`wf_tasks` should carry the minimal explicit lock state:

- `locked_by`
- `lock_session_id`
- `locked_at`

Semantics:

1. `executor_id` remains the planned assignee
2. `locked_by` is the executor currently holding the active ownership lock
3. `lock_session_id` is the concrete session/liveness handle when one exists
4. `locked_at` is the audit timestamp for the current lock holder

This should ship as a store migration plus round-trip support in task
serialization.

## Dispatch And Release Semantics

### Lock acquisition

`POST /wf/:workflow_id/dispatch` should:

1. reject dispatch when the task already has a healthy active lock
2. acquire the lock before returning success
3. persist `locked_by = executor_id`
4. persist `lock_session_id` from the concrete execution surface when available
5. persist `locked_at = now`

For CLI executors, the preferred session handle is the actual dispatch session id
returned by the conversation layer. If that is absent, the deterministic
`managed_session_id` for leased executors is the fallback handle.

For bot and human executors, `lock_session_id` may be `null`, but ownership still
belongs to the assigned executor.

### Lock retention

The lock should remain active while the task is in:

- `dispatched`
- `running`
- `pending_input`

This is important for blocked human work and for tasks waiting on a decision. A
blocked task is still owned until an operator explicitly unlocks it or stale
recovery reclaims it.

### Lock release

Terminal paths should clear active ownership metadata:

1. `/wf/:workflow_id/respond` for `done` and `failed`
2. conversation completion callback path
3. timeout/failure paths that make the task no longer actively owned

The release operation should preserve the completion/failure audit trail in
events even after the active lock fields are cleared.

## Dependency-Driven Automatic Unblock

### Current State

`wf_tasks` already carries a `depends_on` field (JSON array of task ids). This
field is persisted but has no runtime effect — the control plane does not
evaluate it when tasks complete.

### Semantics

When a task reaches terminal status (`done`), the completion path should:

1. query all tasks in the same workflow whose `depends_on` includes the
   completed task id
2. for each such task, check whether all entries in its `depends_on` array now
   resolve to tasks with terminal `done` status
3. if all dependencies are satisfied and the task is still `pending`, mark it as
   ready for dispatch (emit a `task_dependency_satisfied` event)
4. do not auto-dispatch — the orchestrator decides when and how to dispatch
   newly unblocked tasks

A `failed` task does not unblock dependents. If a dependency fails, downstream
tasks remain blocked until an operator intervenes (reassigns, retries, or
cancels).

### Implementation

The unblock check belongs in the respond/completion path of
`cli-bridge/workflow-router.js`, immediately after lock release and completion
payload persistence. It should run inside the same transaction or immediately
after the terminal status write.

Store helper needed in `cli-bridge/workflow-store.js`:

- `getTasksDependingOn(workflowId, taskId)` — returns tasks whose `depends_on`
  JSON array contains the given task id
- `areAllDependenciesDone(workflowId, dependsOnArray)` — returns true when
  every task id in the array has status `done`

### Event

- `task_dependency_satisfied` — emitted when a pending task's last dependency
  completes, payload includes `task_id`, `satisfied_by` (the completing task),
  and the full `depends_on` list

### Non-Goals

- automatic dispatch of unblocked tasks (orchestrator responsibility)
- dependency cycle detection (plan validation responsibility)
- cascading failure propagation (deferred; operator handles failed dependencies)

## Liveness-Aware Unlock Rules

Manual unlock and stale recovery must reuse explicit control-plane signals before
they consider a lock reclaimable.

Healthy ownership means at least one of the following is true:

1. the task's `lock_session_id` still resolves to an active managed session
2. the owning executor is a managed leased executor with a live session handle
3. the owning executor has recent heartbeat/liveness data and is still online or
   busy

Only when ownership is both old enough and not backed by an active liveness
signal should the control plane clear the lock automatically.

This preserves the PRD rule that recovery must not guess from process names or
heuristics.

## API Surface

### `POST /wf/:workflow_id/tasks/:task_id/unlock`

Purpose:

- explicit operator unlock
- explicit reassignment precursor

Behavior:

1. deny unlock when the current owner is healthy
2. allow unlock when the owner is stale, offline, or missing
3. emit an audit event for both success and refusal

### `POST /wf/:workflow_id/recover-stale-locks`

Input:

- `stale_before`

Behavior:

1. scan locked tasks in the workflow
2. consider only tasks whose `locked_at < stale_before`
3. check executor/session liveness before recovery
4. clear only locks that fail the liveness check
5. return both recovered tasks and tasks blocked by live ownership

Recommended response shape:

```json
{
  "recovered_count": 1,
  "recovered_task_ids": ["t-1"],
  "blocked_by_liveness": ["t-2"]
}
```

## Event Contract

Phase 2 should make lock transitions visible in the workflow event log:

- `task_lock_acquired`
- `task_unlock_denied`
- `task_unlocked`
- `task_lock_recovered`

Event payloads should include the lock owner, session handle when present, and
the reason for the action.

## Implementation Seams

Primary runtime files:

1. `cli-bridge/workflow-store.js`
2. `cli-bridge/workflow-router.js`

Supporting seam:

1. `cli-bridge/workflow-executor-lifecycle.js`

Expected store work:

1. add a new migration for lock columns
2. allow `updateTask()` to write lock fields
3. add helper queries for locked tasks and active ownership checks
4. add `getTasksDependingOn()` and `areAllDependenciesDone()` helpers

Expected router work:

1. persist lock metadata during dispatch
2. clear lock metadata on terminal completion
3. add unlock route
4. add stale recovery route
5. log lock lifecycle events
6. evaluate and emit dependency unblock events on task completion

Expected lifecycle-manager support:

1. expose a small liveness helper that answers whether a lock owner is still
   healthy from session/workflow state
2. keep that helper grounded in explicit managed handles, not process scanning

## Adjacency Boundaries

Phase 2 should reuse but not absorb later-phase executor lifecycle work:

1. `managed_session_id` and `owner_workflow_id` are valid liveness inputs
2. lease TTL cleanup remains Phase 3 ownership
3. worktree-backed executor spawning remains Phase 3 ownership

Phase 2 should also avoid re-opening settled Phase 1 decisions:

1. keep one canonical coordination object
2. do not invent a second ownership schema in prompt text
3. normalize any remaining protocol-version drift as cleanup, not as a new
   Phase 2 contract

## Verification

Minimum focused verification:

```bash
node --test \
  test/workflow-store.test.js \
  test/workflow-router.test.js \
  test/workflow-e2e.test.js
```

Required assertions:

1. task lock metadata round-trips through the store
2. dispatch acquires active ownership lock metadata
3. manual unlock refuses healthy active ownership
4. stale recovery only unlocks tasks that fail the liveness check
5. terminal completion clears the active lock while preserving completion audit
6. completing a task emits `task_dependency_satisfied` for unblocked dependents
7. a pending task with mixed done/non-done dependencies remains blocked
8. a failed dependency does not unblock downstream tasks

Supplemental grep check:

```bash
rg -n "locked_by|lock_session_id|locked_at|recover-stale-locks|task_lock_" \
  cli-bridge/workflow-store.js \
  cli-bridge/workflow-router.js \
  cli-bridge/test/workflow-store.test.js \
  cli-bridge/test/workflow-router.test.js \
  cli-bridge/test/workflow-e2e.test.js
```

## Residual Risks

1. current Phase 1 docs use `openclaw.coordination.v1`, while the live
   coordination helper currently emits `openclaw.phase1.coordination.v1`
2. the human status endpoint still accepts transitional alias `working`, which
   should not leak into new lock-state semantics as canonical vocabulary
3. broad `Alan` runtime changes in the current worktree should not be treated as
   control-plane lock truth unless they explicitly add workflow/task/executor
   state

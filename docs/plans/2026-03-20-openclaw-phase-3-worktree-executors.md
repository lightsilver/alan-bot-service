# OpenClaw Phase 3 Worktree-Backed Leased Coding Executors

## Goal

Scale coding executor capacity safely by adding worktree-backed isolation,
capacity-aware dispatch routing, and lifecycle-tied cleanup to the existing
leased executor infrastructure.

Phase 2 made task ownership explicit and recoverable. Phase 3 makes executor
capacity elastic: the control plane can burst-create isolated coding executors
on demand, route work to them, and reclaim them when the workflow completes or
TTLs expire — without ever touching unmanaged human sessions.

## Current Gap Snapshot

The current repo state already contains substantial executor lifecycle work
from Phase 2 adjacency:

1. `workflow-executor-lifecycle.js` implements `isManagedLeasedExecutor()`,
   `normalizeExecutorRegistration()`, `claimExecutor()`, `releaseExecutor()`,
   `evaluateTaskLockRecovery()`, `reapExpiredExecutors()`, and
   `cleanupExecutor()`
2. `workflow-store.js` persists executor config including `lifecycle`,
   `managed_by`, `spawn_token`, `managed_session_id`, `idle_ttl_ms`,
   `hard_ttl_ms`, `cleanup_policy`, `leased_at`, `lease_expires_at`
3. `workflow-router.js` calls `lifecycleManager.claimExecutor()` on dispatch
   and `lifecycleManager.releaseExecutor()` on completion
4. `tmux-manager.js` can create/kill tmux sessions with arbitrary `cwd`
5. `cleanupExecutor()` already closes conversations, kills tmux sessions,
   removes from sessions map, and deletes from store

But the active runtime still does not implement:

1. **Worktree provisioning** — no `git worktree add` tied to executor creation
2. **Dispatch routing** — no capacity check or auto-spawn when all executors
   are busy
3. **Worktree cleanup** — `cleanupExecutor()` does not remove git worktrees
4. **Checkpoint before cleanup** — no `git stash`/`git commit` before worktree
   removal
5. **Worktree metadata** — executor config does not carry `worktree_path`,
   `worktree_branch`, or `worktree_created_at`
6. **Capacity cap** — no `max_leased_executors` enforcement
7. **Liveness registry integration** — executor liveness is queryable but not
   yet surfaced as a first-class registry endpoint

## Scope Freeze

Phase 3 owns:

1. worktree provisioning tied to executor lifecycle
2. worktree metadata on executor config
3. capacity-aware dispatch routing with auto-spawn
4. worktree checkpoint (stash/commit) before cleanup
5. worktree removal tied to executor cleanup
6. `max_leased_executors` capacity cap enforcement
7. liveness registry endpoint for executor/session health
8. background reaper integration with worktree cleanup
9. safety boundaries: never auto-kill unmanaged sessions, never remove
   worktrees without checkpoint

Phase 3 does not own:

1. task lock metadata or stale lock recovery (Phase 2, already landed)
2. agent coordination protocol or structured completion payloads (Phase 1)
3. operator board or console UI (Phase 4)
4. remote executor infrastructure or cross-machine worktrees (deferred)
5. worktree merge/PR automation (orchestrator responsibility, not control plane)
6. branch naming policy beyond the deterministic convention defined here

## Failing Plan Checklist

Before Phase 3 is complete, the runtime must answer all of the following:

1. when a coding task is dispatched, does the executor have an isolated
   worktree?
2. what is the deterministic path and branch name for a given executor's
   worktree?
3. when all executors are busy, can the control plane spawn a new one up to
   the capacity cap?
4. when a workflow completes, are all its worktrees checkpointed and removed?
5. when a leased executor's TTL expires, is its worktree checkpointed and
   removed?
6. can an operator query which executors are alive, what worktrees they own,
   and what sessions back them?
7. does cleanup ever touch an unmanaged session or a worktree not owned by
   the control plane?

## Runtime State Model

### Executor Worktree Metadata

The executor `config` JSON object gains the following fields when a worktree is
provisioned:

```json
{
  "lifecycle": "leased",
  "managed_by": "cli-bridge",
  "spawn_token": "uuid",
  "managed_session_id": "wfexec-{executor_id}",
  "owner_workflow_id": "wf-abc123",
  "idle_ttl_ms": 900000,
  "hard_ttl_ms": 86400000,
  "cleanup_policy": "idle_or_hard_ttl",
  "leased_at": "2026-03-21T00:00:00.000Z",
  "lease_expires_at": "2026-03-21T00:15:00.000Z",

  "worktree_path": "/repo/.worktrees/wf-abc123/exec-def456/",
  "worktree_branch": "wf/abc123/exec-def456",
  "worktree_created_at": "2026-03-21T00:00:00.000Z",
  "worktree_repo_root": "/repo",
  "worktree_checkpoint_policy": "stash_or_commit"
}
```

Fields added by Phase 3:

- `worktree_path` — absolute path to the worktree directory
- `worktree_branch` — deterministic branch name for the worktree
- `worktree_created_at` — ISO timestamp of worktree creation
- `worktree_repo_root` — the source repo root the worktree was created from
- `worktree_checkpoint_policy` — `stash_or_commit` (default) or `commit_only`

### Worktree Path Convention

```
{repo_root}/.worktrees/wf-{workflow_id}/exec-{executor_id}/
```

The branch name follows the same structure:

```
wf/{workflow_id}/exec/{executor_id}
```

This convention ensures:

1. all control-plane worktrees live under `.worktrees/` (easy to `.gitignore`)
2. worktrees are grouped by workflow for bulk cleanup
3. branch names are deterministic and traceable to both workflow and executor
4. no collision with human-created worktrees outside `.worktrees/`

### Capacity Model

The control plane maintains a `max_leased_executors` cap (default: 4,
configurable via `CLI_BRIDGE_MAX_LEASED_EXECUTORS` env var).

Capacity state at any moment:

```
active_leased = count of executors where
  isManagedLeasedExecutor(executor) === true
  AND status IN ('online', 'busy')

available_capacity = max_leased_executors - active_leased
```

When a dispatch request arrives and no idle leased executor is available:

1. if `available_capacity > 0` → spawn a new leased executor with worktree
2. if `available_capacity === 0` → reject dispatch with `503 capacity_exhausted`

## Worktree Provisioning Semantics

### Spawn Flow

When the control plane decides to create a new worktree-backed executor:

1. **Register executor** in `wfStore` with `lifecycle: 'leased'`, status
   `offline`, and a fresh `spawn_token`
2. **Normalize registration** via `normalizeExecutorRegistration()` to set
   TTLs, `managed_by`, and `managed_session_id`
3. **Create worktree** via `git worktree add`:
   ```bash
   git worktree add -b "wf/{workflow_id}/exec/{executor_id}" \
     ".worktrees/wf-{workflow_id}/exec-{executor_id}" HEAD
   ```
4. **Update executor config** with `worktree_path`, `worktree_branch`,
   `worktree_created_at`, `worktree_repo_root`
5. **Start tmux session** in the worktree directory via `tmux.run()` with
   `cwd` set to the worktree path
6. **Set executor status** to `online`
7. **Log event** `executor_spawned` with worktree metadata

If any step fails after executor registration, the spawn must roll back:
delete the executor from the store, remove the worktree if it was created,
and kill the tmux session if it was started.

### Worktree Creation Helper

New function in `workflow-executor-lifecycle.js`:

```javascript
async provisionWorktree(executorId, { workflowId, repoRoot }) {
  const executor = this.wfStore.getExecutor(executorId);
  if (!executor) throw new Error('executor_not_found');

  const worktreePath = path.join(
    repoRoot, '.worktrees',
    `wf-${workflowId}`, `exec-${executorId}`
  );
  const branchName = `wf/${workflowId}/exec/${executorId}`;

  // Create parent directory
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });

  // Create worktree from HEAD
  execSync(
    `git worktree add -b "${branchName}" "${worktreePath}" HEAD`,
    { cwd: repoRoot, timeout: 30000 }
  );

  const nowIso = toIso(this.now());
  const nextConfig = {
    ...executor.config,
    worktree_path: worktreePath,
    worktree_branch: branchName,
    worktree_created_at: nowIso,
    worktree_repo_root: repoRoot,
    worktree_checkpoint_policy: 'stash_or_commit',
    owner_workflow_id: workflowId,
  };

  this.wfStore.updateExecutor(executorId, { config: nextConfig });
  return { worktreePath, branchName };
}
```

## Worktree Cleanup Semantics

### Checkpoint Before Removal

Before removing a worktree, the control plane must checkpoint any uncommitted
work. This prevents silent data loss when TTLs expire or workflows complete.

Checkpoint flow:

1. `cd` into the worktree path
2. Check `git status --porcelain` for uncommitted changes
3. If changes exist:
   a. Try `git stash push -m "openclaw-checkpoint-{executor_id}-{timestamp}"`
   b. If stash fails (e.g., untracked files), fall back to:
      ```bash
      git add -A
      git commit -m "openclaw: auto-checkpoint exec-{executor_id} [skip ci]"
      ```
4. Log the checkpoint action as a workflow event

If `worktree_checkpoint_policy` is `commit_only`, skip the stash attempt and
go directly to add+commit.

### Worktree Removal Helper

New function in `workflow-executor-lifecycle.js`:

```javascript
async removeWorktree(executorId, { reason = 'cleanup' } = {}) {
  const executor = this.wfStore.getExecutor(executorId);
  if (!executor?.config?.worktree_path) return false;

  const { worktree_path, worktree_branch, worktree_repo_root } =
    executor.config;

  // Checkpoint uncommitted work
  await this.checkpointWorktree(executorId);

  // Remove the worktree
  try {
    execSync(
      `git worktree remove --force "${worktree_path}"`,
      { cwd: worktree_repo_root, timeout: 30000 }
    );
  } catch (err) {
    // If worktree dir already gone, prune instead
    execSync(
      `git worktree prune`,
      { cwd: worktree_repo_root, timeout: 10000 }
    );
  }

  // Delete the branch (safe — work is checkpointed)
  try {
    execSync(
      `git branch -D "${worktree_branch}"`,
      { cwd: worktree_repo_root, timeout: 10000 }
    );
  } catch {
    // Branch may already be gone
  }

  // Clear worktree metadata from executor config
  const nextConfig = { ...executor.config };
  delete nextConfig.worktree_path;
  delete nextConfig.worktree_branch;
  delete nextConfig.worktree_created_at;
  delete nextConfig.worktree_repo_root;
  delete nextConfig.worktree_checkpoint_policy;
  this.wfStore.updateExecutor(executorId, { config: nextConfig });

  return true;
}
```

### Integration With Existing cleanupExecutor()

The existing `cleanupExecutor()` in `workflow-executor-lifecycle.js` must be
extended to call `removeWorktree()` before deleting the executor from the
store. The updated flow becomes:

1. check `isManagedLeasedExecutor()` — skip if not managed
2. check `hasActiveTasksForExecutor()` — skip if tasks still active
3. **checkpoint and remove worktree** via `removeWorktree()`
4. close managed conversations (existing)
5. kill tmux session (existing)
6. remove from sessions map (existing)
7. delete executor from store (existing)
8. log `executor_cleaned_up` event with worktree metadata

### Integration With reapExpiredExecutors()

No changes needed to `reapExpiredExecutors()` itself — it already calls
`cleanupExecutor()` for expired leased executors. The worktree cleanup
happens automatically through the extended `cleanupExecutor()`.

### Integration With cleanupWorkflowExecutors()

No changes needed — it already iterates managed leased executors owned by the
workflow and calls `cleanupExecutor()` for each.

## Dispatch Routing Semantics

### Current Dispatch Flow

The current `POST /wf/:workflow_id/dispatch` in `workflow-router.js` requires
the task to already have an `executor_id` assigned. It does not perform
capacity checks or auto-spawn.

### Phase 3 Dispatch Routing

Phase 3 adds a routing layer that runs before the existing dispatch logic.
When a coding task arrives for dispatch:

1. **If task already has `executor_id`** — use existing flow unchanged
2. **If task has no `executor_id` and `type` is `coding`** — enter routing:
   a. **Prefer idle leased executor** — find a managed leased executor with
      `status === 'online'` and a valid worktree, prefer one owned by the
      same workflow
   b. **Spawn new if none available** — if no idle executor and
      `available_capacity > 0`, spawn a new worktree-backed executor, assign
      it to the task
   c. **Reject if at capacity** — if no idle executor and
      `available_capacity === 0`, return `503` with
      `{ error: 'capacity_exhausted', active_leased, max_leased_executors }`
3. **Assign executor to task** — `wfStore.updateTask(taskId, { executor_id })`
4. **Continue with existing dispatch flow** — lock acquisition, adapter
   dispatch, event logging

### Routing Helper

New function in `workflow-executor-lifecycle.js`:

```javascript
async routeCodingTask(workflowId, taskId, { repoRoot, maxLeased }) {
  const max = maxLeased || parseInt(
    process.env.CLI_BRIDGE_MAX_LEASED_EXECUTORS || '4', 10
  );

  // 1. Find idle leased executor (prefer same workflow)
  const executors = this.wfStore.listExecutors();
  const idle = executors
    .filter(e => isManagedLeasedExecutor(e)
      && e.status === 'online'
      && e.config.worktree_path)
    .sort((a, b) => {
      // Prefer same-workflow executors
      const aOwned = a.config.owner_workflow_id === workflowId ? 0 : 1;
      const bOwned = b.config.owner_workflow_id === workflowId ? 0 : 1;
      return aOwned - bOwned;
    });

  if (idle.length > 0) {
    return { executor: idle[0], spawned: false };
  }

  // 2. Check capacity
  const activeLeased = executors.filter(
    e => isManagedLeasedExecutor(e)
      && (e.status === 'online' || e.status === 'busy')
  ).length;

  if (activeLeased >= max) {
    return {
      executor: null,
      spawned: false,
      reason: 'capacity_exhausted',
      active_leased: activeLeased,
      max_leased_executors: max,
    };
  }

  // 3. Spawn new executor with worktree
  const executor = await this.spawnWorktreeExecutor(workflowId, {
    repoRoot,
  });
  return { executor, spawned: true };
}
```

### spawnWorktreeExecutor Helper

Combines executor registration, worktree provisioning, and session start:

```javascript
async spawnWorktreeExecutor(workflowId, { repoRoot }) {
  const executorId = randomUUID();
  const name = `wf-exec-${executorId.slice(0, 8)}`;

  // 1. Register executor
  let executor = this.wfStore.createExecutor({
    id: executorId,
    name,
    type: 'cli',
    address: 'local',
    status: 'offline',
    config: {
      lifecycle: 'leased',
      spawn_token: randomUUID(),
      owner_workflow_id: workflowId,
    },
  });

  // 2. Normalize (sets TTLs, managed_by, managed_session_id)
  executor = this.normalizeExecutorRegistration(executorId);

  try {
    // 3. Create worktree
    const { worktreePath } = await this.provisionWorktree(
      executorId, { workflowId, repoRoot }
    );

    // 4. Start tmux session in worktree
    if (this.tmux) {
      const sessionName = executor.config.managed_session_id;
      // Session starts idle — dispatch will send work later
      this.tmux.run(sessionName, 'bash', [], worktreePath, {});
    }

    // 5. Set online
    this.wfStore.updateExecutor(executorId, { status: 'online' });

    return this.wfStore.getExecutor(executorId);
  } catch (err) {
    // Rollback on failure
    await this.removeWorktree(executorId).catch(() => {});
    this.wfStore.deleteExecutor(executorId);
    throw err;
  }
}
```

## Safety Boundaries

### Never Auto-Kill Unmanaged Sessions

The `isManagedLeasedExecutor()` guard is the single gatekeeper for all
automated cleanup. An executor must satisfy ALL of:

- `type === 'cli'`
- `config.lifecycle === 'leased'`
- `config.managed_by === 'cli-bridge'`
- `config.spawn_token` is a non-empty string

If any condition fails, `cleanupExecutor()` returns `false` and takes no
action. This is unchanged from Phase 2 — Phase 3 inherits the same guard.

### Never Remove Worktrees Without Checkpoint

`removeWorktree()` always calls `checkpointWorktree()` first. If the
checkpoint fails (e.g., git is in a broken state), the worktree removal is
aborted and the failure is logged as an event. The executor remains in the
store with status `offline` for manual operator intervention.

### Worktree Ownership Traceability

Every worktree is traceable to:

- `workflow_id` — via `config.owner_workflow_id`
- `executor_id` — via the executor's `id`
- `worktree_path` — via `config.worktree_path`
- `worktree_branch` — via `config.worktree_branch`

The control plane never removes a worktree that it did not create. The
`.worktrees/` directory convention ensures no collision with human worktrees.

## API Surface

### `POST /wf/:workflow_id/dispatch` (extended)

Existing endpoint, extended with routing for `type: 'coding'` tasks.

New request body fields (optional):

```json
{
  "task_id": "t-123",
  "auto_route": true,
  "repo_root": "/path/to/repo"
}
```

When `auto_route: true` and the task has no `executor_id`:

- routing logic runs before dispatch
- if a new executor is spawned, the response includes `spawned: true` and
  `worktree_path`

New response fields when auto-routed:

```json
{
  "task_id": "t-123",
  "status": "dispatched",
  "executor_id": "exec-456",
  "spawned": true,
  "worktree_path": "/repo/.worktrees/wf-abc/exec-456/"
}
```

### `GET /wf/executors/liveness`

New endpoint. Returns liveness state for all executors.

Response:

```json
{
  "executors": [
    {
      "id": "exec-456",
      "name": "wf-exec-abc12345",
      "type": "cli",
      "status": "online",
      "lifecycle": "leased",
      "managed_by": "cli-bridge",
      "owner_workflow_id": "wf-abc",
      "managed_session_id": "wfexec-exec-456",
      "session_alive": true,
      "worktree_path": "/repo/.worktrees/wf-abc/exec-456/",
      "worktree_exists": true,
      "lease_expires_at": "2026-03-21T00:15:00.000Z",
      "lease_expired": false,
      "last_seen_at": "2026-03-21T00:10:00.000Z",
      "idle_since": "2026-03-21T00:08:00.000Z"
    }
  ],
  "capacity": {
    "max_leased_executors": 4,
    "active_leased": 2,
    "available": 2
  }
}
```

Liveness checks performed per executor:

1. `session_alive` — `tmux.hasSession(managed_session_id)`
2. `worktree_exists` — `fs.existsSync(worktree_path)`
3. `lease_expired` — `now >= lease_expires_at`

### `POST /wf/executors/:id/checkpoint`

New endpoint. Manually triggers a checkpoint on an executor's worktree.

Response:

```json
{
  "executor_id": "exec-456",
  "checkpoint_type": "stash",
  "stash_ref": "stash@{0}",
  "had_changes": true
}
```

### `DELETE /wf/executors/:id` (extended)

Existing endpoint, extended to checkpoint and remove worktree before deleting
the executor. The existing `cleanupExecutor()` integration handles this
automatically through the extended cleanup flow.

## Event Contract

Phase 3 adds the following events to the workflow event log:

- `executor_spawned` — emitted when a new worktree-backed executor is created
  - payload: `{ executor_id, worktree_path, worktree_branch, workflow_id }`
- `worktree_provisioned` — emitted after successful `git worktree add`
  - payload: `{ executor_id, worktree_path, worktree_branch, repo_root }`
- `worktree_checkpoint` — emitted when work is checkpointed before cleanup
  - payload: `{ executor_id, checkpoint_type, stash_ref?, commit_sha?, had_changes }`
- `worktree_removed` — emitted after successful worktree removal
  - payload: `{ executor_id, worktree_path, worktree_branch, reason }`
- `executor_cleaned_up` — already exists, extended with worktree metadata
  - payload adds: `{ worktree_path, worktree_branch, checkpoint_type }`
- `capacity_exhausted` — emitted when dispatch routing hits the cap
  - payload: `{ workflow_id, task_id, active_leased, max_leased_executors }`
- `executor_routed` — emitted when routing assigns an executor to a task
  - payload: `{ executor_id, task_id, workflow_id, spawned, worktree_path }`

## Implementation Seams

### Primary runtime files

1. **`cli-bridge/workflow-executor-lifecycle.js`** — main Phase 3 seam
   - Add `provisionWorktree()`
   - Add `checkpointWorktree()`
   - Add `removeWorktree()`
   - Add `spawnWorktreeExecutor()`
   - Add `routeCodingTask()`
   - Add `getLivenessState()`
   - Extend `cleanupExecutor()` to call `removeWorktree()` before deletion
   - Add `fs` and `child_process` imports for git operations

2. **`cli-bridge/workflow-router.js`** — dispatch routing integration
   - Extend `POST /wf/:workflow_id/dispatch` with auto-routing for coding
     tasks
   - Add `GET /wf/executors/liveness` endpoint
   - Add `POST /wf/executors/:id/checkpoint` endpoint
   - Wire `lifecycleManager.routeCodingTask()` into dispatch flow

3. **`cli-bridge/workflow-store.js`** — no schema changes needed
   - Worktree metadata lives in the executor `config` JSON column (already
     supports arbitrary JSON)
   - No new migration required

4. **`cli-bridge/tmux-manager.js`** — no changes needed
   - `run()` already accepts arbitrary `cwd`, which will be the worktree path
   - `hasSession()` already checks session existence for liveness
   - `killSession()` already handles cleanup

### Supporting seams

1. **`cli-bridge/server.js`** — wire `repoRoot` config for worktree
   provisioning (from `CLI_BRIDGE_REPO_ROOT` env var or auto-detected)
2. **`cli-bridge/workflow-adapters.js`** — `CLIAdapter.dispatch()` may need
   to pass `worktree_path` as the `cwd` for the conversation when the
   executor has a worktree

### Expected lifecycle-manager additions

| Method | Purpose | Calls |
| --- | --- | --- |
| `provisionWorktree(executorId, opts)` | Create git worktree and update config | `git worktree add`, `wfStore.updateExecutor()` |
| `checkpointWorktree(executorId)` | Stash or commit uncommitted work | `git status`, `git stash` or `git add + commit` |
| `removeWorktree(executorId, opts)` | Checkpoint then remove worktree | `checkpointWorktree()`, `git worktree remove`, `git branch -D` |
| `spawnWorktreeExecutor(workflowId, opts)` | Full spawn: register + worktree + session | `createExecutor()`, `normalizeExecutorRegistration()`, `provisionWorktree()`, `tmux.run()` |
| `routeCodingTask(workflowId, taskId, opts)` | Find idle or spawn new executor | `listExecutors()`, `spawnWorktreeExecutor()` |
| `getLivenessState()` | Return liveness for all executors | `listExecutors()`, `tmux.hasSession()`, `fs.existsSync()` |

### Expected router additions

| Route | Method | Purpose |
| --- | --- | --- |
| `/wf/executors/liveness` | GET | Liveness registry query |
| `/wf/executors/:id/checkpoint` | POST | Manual worktree checkpoint |
| `/wf/:workflow_id/dispatch` | POST (extended) | Auto-routing for coding tasks |

## Adjacency Boundaries

Phase 3 should reuse but not absorb other-phase work:

1. **Phase 2 lock semantics** — worktree-backed executors acquire task locks
   through the same dispatch path as Phase 2. Phase 3 does not invent a
   separate lock model for worktree ownership.
2. **Phase 2 stale recovery** — `evaluateTaskLockRecovery()` already
   understands managed leased executors and lease expiry. Phase 3 enriches the
   liveness signal (worktree existence, session alive) but does not change
   recovery semantics.
3. **Phase 1 coordination protocol** — worktree-backed executors receive the
   same `openclaw.coordination.v1` payload as all other executors. Phase 3
   does not extend the coordination contract.
4. **Phase 4 board** — the liveness endpoint (`GET /wf/executors/liveness`) is
   Phase 3's contribution to operator visibility. The board UI that consumes
   it is Phase 4 scope.
5. **Worktree merge/PR** — once an executor's worktree has checkpointed work,
   merging that work back to the main branch is an orchestrator decision, not
   a control-plane responsibility.

## Verification

### Minimum focused verification

```bash
node --test \
  cli-bridge/test/workflow-executor-lifecycle.test.js \
  cli-bridge/test/workflow-router.test.js \
  cli-bridge/test/workflow-e2e.test.js
```

### Required assertions

1. `provisionWorktree()` creates a git worktree at the expected path and
   branch
2. `checkpointWorktree()` stashes or commits uncommitted changes
3. `removeWorktree()` checkpoints before removal and cleans up the branch
4. `cleanupExecutor()` now removes worktrees before deleting the executor
5. `routeCodingTask()` prefers idle leased executors over spawning new ones
6. `routeCodingTask()` spawns new when none available and capacity allows
7. `routeCodingTask()` returns `capacity_exhausted` when at cap
8. `spawnWorktreeExecutor()` rolls back on failure (no orphaned executors or
   worktrees)
9. `GET /wf/executors/liveness` returns session_alive, worktree_exists, and
   capacity
10. `POST /wf/executors/:id/checkpoint` triggers checkpoint without cleanup
11. dispatch with `auto_route: true` assigns and dispatches in one call
12. cleanup never touches executors where `isManagedLeasedExecutor()` is false

### Supplemental grep check

```bash
rg -n "worktree|provisionWorktree|checkpointWorktree|removeWorktree|routeCodingTask|spawnWorktreeExecutor|getLivenessState|capacity_exhausted" \
  cli-bridge/workflow-executor-lifecycle.js \
  cli-bridge/workflow-router.js \
  cli-bridge/test/workflow-executor-lifecycle.test.js \
  cli-bridge/test/workflow-router.test.js
```

## Residual Risks

1. `git worktree add` can fail if the branch already exists (e.g., from a
   previous incomplete cleanup). The `provisionWorktree()` helper should
   detect and handle this, but edge cases with concurrent spawns to the same
   workflow could cause transient failures.

2. `git stash` does not capture untracked files by default. The checkpoint
   flow falls back to `git add -A && git commit`, but this creates a commit
   on the worktree branch that may confuse downstream merge workflows if the
   orchestrator expects a clean branch.

3. The `max_leased_executors` cap is process-global, not per-workflow. A
   single large workflow could exhaust the cap and starve other workflows.
   Per-workflow caps are deferred — the orchestrator should manage this
   through dispatch scheduling.

4. The worktree path convention uses executor IDs, which are UUIDs. If many
   executors are created and cleaned up over time, `.worktrees/` will
   accumulate empty directories. Periodic `git worktree prune` in the reaper
   mitigates this.

5. The `removeWorktree()` helper uses `git worktree remove --force`, which
   will discard uncommitted changes if the checkpoint step failed silently.
   The checkpoint-first design should prevent this, but a bug in checkpoint
   detection could lead to data loss.

6. Session liveness check via `tmux.hasSession()` is a point-in-time check.
   The session could die between the liveness check and the dispatch. This is
   acceptable because dispatch will fail and the task will time out, triggering
   stale recovery via Phase 2 mechanisms.

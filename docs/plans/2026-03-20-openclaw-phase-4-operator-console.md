# OpenClaw Phase 4 Operator Console

## Goal

Give human operators a browser-accessible board that materializes the full
workflow/executor/task/lock state from the control plane, and provides
intervention commands that flow through the same control-plane POST endpoints
agents use. No second orchestration state source. No framework dependency.

Phase 4 is the first phase that puts a human-readable surface on top of the
control-plane truth established in Phases 1-3. Phase 1 standardized the
protocol. Phase 2 made ownership explicit and recoverable. Phase 3 gave
executors worktree-backed lifecycles. Phase 4 makes all of that visible and
actionable from a browser.

## Current Gap Snapshot

The current repo state already contains the full read surface needed for a
board:

1. `GET /wf` lists workflows with status filter
2. `GET /wf/:id` returns workflow with tasks and recent events (limit 20)
3. `GET /wf/:id/status` returns workflow status summary with task counts
4. `GET /wf/:id/tasks` lists tasks with status filter
5. `GET /wf/:id/tasks/:task_id` returns single task with lock metadata
6. `GET /wf/:id/events` returns events with after/limit params
7. `GET /wf/executors` lists executors with type/status filters
8. `GET /wf/executors/:id` returns single executor with lifecycle metadata

Intervention endpoints also exist:

1. `POST /wf/:id/tasks/:task_id/human-status` sets task blocked/done
2. `POST /wf/:id/tasks/:task_id/unlock` explicit operator unlock (Phase 2)
3. `POST /wf/:id/recover-stale-locks` batch stale recovery (Phase 2)
4. `POST /wf/:id/tasks/:task_id/retry` retry failed/timeout tasks

But the runtime still does not provide:

1. a served HTML/JS board at any route
2. an aggregated board-specific endpoint that combines workflow + executor +
   lock state into a single response
3. any browser-callable intervention surface
4. color-coded health/stale/failure indicators
5. operator action audit trail visible in the board UI

## Scope Freeze

Phase 4 owns:

1. static HTML/JS/CSS board served from `cli-bridge`
2. board route mounting in `cli-bridge/server.js`
3. board-specific aggregation endpoint (single fetch for full board state)
4. browser-callable intervention actions through existing POST endpoints
5. polling-based refresh loop (SSE is an optional future enhancement)
6. operator action confirmation and audit visibility in the UI

Phase 4 does not own:

1. new orchestration state or data stores (board is a pure read projection)
2. lock semantics or stale recovery logic (Phase 2 owns)
3. executor lifecycle, worktree provisioning, or cleanup (Phase 3 owns)
4. autonomous reassignment policy (deferred)
5. agent-to-agent messaging (deferred; all coordination flows through control
   plane)
6. SSE push from server to board (optional enhancement, not MVP)
7. authentication or access control on the board (deferred; localhost-only MVP)

## Failing Plan Checklist

Before Phase 4 is complete, the runtime must answer all of the following:

1. can an operator open a browser and see all active workflows?
2. can the operator see every executor with its type, status, and liveness?
3. can the operator see every task with its status, lock owner, and staleness?
4. can the operator distinguish persistent vs leased executors at a glance?
5. can the operator mark a task as blocked from the board?
6. can the operator unlock a stale task from the board?
7. can the operator trigger stale lock recovery from the board?
8. can the operator retry a failed task from the board?
9. are all intervention actions logged as workflow events and visible in the
   board's event feed?
10. does the board auto-refresh without manual page reload?

## State Materialization

### Principle

The board is a pure read projection of control-plane truth. It creates no
independent state. Every value displayed is fetched from existing GET endpoints
on each refresh cycle. If the board process dies, zero state is lost.

### Data Flow

```
 ┌─────────────┐   GET /wf/board-state   ┌──────────────┐
 │  Browser JS  │ ◄─────────────────────► │  cli-bridge   │
 │  (polling)   │                         │  server.js    │
 └──────┬───────┘                         └──────┬────────┘
        │                                        │
        │  POST /wf/:id/tasks/:tid/unlock        │  reads from
        │  POST /wf/:id/recover-stale-locks      │  WorkflowStore
        │  POST /wf/:id/tasks/:tid/human-status  │  (SQLite)
        │  POST /wf/:id/tasks/:tid/retry         │
        ▼                                        ▼
 ┌─────────────┐                         ┌──────────────┐
 │  Intervention│ ──────────────────────► │  wf_tasks     │
 │  Actions     │   same POST endpoints  │  wf_executors │
 └─────────────┘   agents use            │  wf_events    │
                                         └──────────────┘
```

### Refresh Strategy

- Default poll interval: 5 seconds
- Configurable via UI toggle: 2s / 5s / 10s / 30s / paused
- Each poll fetches `GET /wf/board-state` (new aggregation endpoint)
- Differential rendering: only update DOM nodes whose data changed
- Poll pauses automatically when browser tab is hidden (Page Visibility API)

### Board-State Aggregation Endpoint

`GET /wf/board-state` returns a single JSON payload combining all board panels:

```json
{
  "timestamp": "2026-03-21T14:30:00.000Z",
  "workflows": [
    {
      "id": "wf-1",
      "name": "feature-auth",
      "status": "active",
      "orchestrator_id": "exec-1",
      "created_at": "...",
      "task_summary": {
        "total": 5,
        "pending": 1,
        "dispatched": 1,
        "running": 1,
        "done": 2,
        "failed": 0,
        "timeout": 0,
        "pending_input": 0
      }
    }
  ],
  "executors": [
    {
      "id": "exec-1",
      "name": "claude-main",
      "type": "cli",
      "status": "online",
      "last_seen_at": "...",
      "active_task_count": 1,
      "is_leased": false
    }
  ],
  "tasks": [
    {
      "id": "t-1",
      "workflow_id": "wf-1",
      "name": "implement-login",
      "status": "running",
      "executor_id": "exec-1",
      "locked_by": "exec-1",
      "lock_session_id": "sess-abc",
      "locked_at": "...",
      "depends_on": [],
      "retry_count": 0,
      "max_retries": 2,
      "dispatched_at": "...",
      "created_at": "..."
    }
  ],
  "recent_events": [
    {
      "id": 42,
      "workflow_id": "wf-1",
      "task_id": "t-1",
      "event_type": "task_dispatched",
      "actor": "api",
      "data": {},
      "created_at": "..."
    }
  ],
  "stale_indicators": {
    "stale_locks": ["t-3"],
    "offline_executors": ["exec-2"],
    "timed_out_tasks": ["t-5"]
  }
}
```

The aggregation endpoint is a convenience projection. It calls the same store
methods the individual GET endpoints use. No new queries, no new tables.

Stale detection logic for `stale_indicators`:

- `stale_locks`: tasks where `locked_at` is older than 10 minutes and the
  owning executor's `last_seen_at` is older than 5 minutes or status is
  `offline`
- `offline_executors`: executors with status `offline` or `last_seen_at` older
  than 5 minutes
- `timed_out_tasks`: tasks with status `timeout`

## UI Scope

### Technology

- HTML + vanilla JS + inline CSS (single `index.html` or small file set)
- No framework dependency (no React, Vue, Svelte)
- No build step (no webpack, vite, esbuild)
- Served as static files from `cli-bridge/board/`
- Route: `GET /board` serves `cli-bridge/board/index.html`
- All API calls use `fetch()` against the same origin

### Layout Wireframe

```
┌─────────────────────────────────────────────────────────────────┐
│  OpenClaw Operator Board          [Refresh: 5s ▼] [⟳ Now]      │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─── Workflows ──────────────────────────────────────────────┐ │
│  │ ● feature-auth    active   5 tasks  (2 done, 1 running)   │ │
│  │ ○ bugfix-nav      completed 3 tasks (3 done)              │ │
│  │ ▲ deploy-staging  active   4 tasks  (1 failed)            │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─── Executor Fleet ─────────────────────────────────────────┐ │
│  │ Name            Type   Status   Last Seen    Tasks  Leased │ │
│  │ claude-main     cli    🟢 online  2m ago       1     no    │ │
│  │ codex-worker-1  cli    🟡 busy    30s ago      2     yes   │ │
│  │ review-bot      bot    🔴 offline 15m ago      0     no    │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─── Task Board (workflow: feature-auth) ────────────────────┐ │
│  │                                                            │ │
│  │  PENDING        DISPATCHED      RUNNING        DONE        │ │
│  │  ┌──────────┐  ┌──────────┐   ┌──────────┐  ┌──────────┐ │ │
│  │  │write-tests│  │          │   │implement │  │design-api│ │ │
│  │  │          │  │          │   │-login    │  │          │ │ │
│  │  │ deps: t-1│  │          │   │🔒 claude │  │ ✓ done   │ │ │
│  │  └──────────┘  └──────────┘   │ 12m ago  │  └──────────┘ │ │
│  │                               └──────────┘  ┌──────────┐ │ │
│  │  FAILED/STALE                               │setup-db  │ │ │
│  │  ┌──────────┐                               │ ✓ done   │ │ │
│  │  │deploy    │                               └──────────┘ │ │
│  │  │⚠ timeout │                                            │ │
│  │  │[Retry]   │                                            │ │
│  │  └──────────┘                                            │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─── Event Feed ─────────────────────────────────────────────┐ │
│  │ 14:30:02  task_dispatched    implement-login → claude-main │ │
│  │ 14:29:58  task_completed     setup-db                      │ │
│  │ 14:29:55  task_lock_acquired implement-login               │ │
│  │ 14:25:01  workflow_created   feature-auth                  │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─── Intervention Panel ─────────────────────────────────────┐ │
│  │ Task: [implement-login ▼]                                  │ │
│  │ [Mark Blocked] [Unlock] [Retry] [Recover Stale Locks]      │ │
│  │ Status: last action succeeded ✓                            │ │
│  └────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### Color Coding

| Indicator | Color | CSS class | Meaning |
| --- | --- | --- | --- |
| Executor online | green `#22c55e` | `.status-online` | Heartbeat recent, status online |
| Executor busy | yellow `#eab308` | `.status-busy` | Heartbeat recent, status busy |
| Executor offline | red `#ef4444` | `.status-offline` | No heartbeat or status offline |
| Task pending | gray `#9ca3af` | `.task-pending` | Waiting for dispatch |
| Task dispatched | blue `#3b82f6` | `.task-dispatched` | Sent to executor |
| Task running | green `#22c55e` | `.task-running` | Actively executing |
| Task done | dim green `#86efac` | `.task-done` | Completed successfully |
| Task failed | red `#ef4444` | `.task-failed` | Terminal failure |
| Task timeout | orange `#f97316` | `.task-timeout` | Exceeded timeout |
| Task pending_input | yellow `#eab308` | `.task-pending-input` | Blocked, waiting on human |
| Stale lock | pulsing orange border | `.lock-stale` | Lock older than threshold |
| Active lock | solid blue border | `.lock-active` | Healthy active ownership |
| Leased executor | dashed border | `.executor-leased` | Worktree-backed, ephemeral |

### Panel Behavior

Workflow panel:
- Click a workflow row to select it as the active context
- Task board and event feed filter to the selected workflow
- Status badge shows task summary counts inline

Executor fleet panel:
- Always shows all executors regardless of selected workflow
- "Last Seen" column shows relative time (e.g., "2m ago")
- "Tasks" column shows count of non-terminal tasks assigned
- "Leased" column shows yes/no based on executor metadata

Task board panel:
- Column-based layout grouped by status
- Each card shows: task name, executor name, lock indicator, age
- Stale locks get a pulsing orange border
- Cards with `depends_on` show dependency badges
- Click a card to select it in the intervention panel

Event feed panel:
- Reverse chronological (newest first)
- Auto-scrolls to top on new events
- Shows last 50 events for the selected workflow
- Intervention events highlighted with a distinct background color

## Intervention Commands

All intervention actions flow through existing control-plane POST endpoints.
The board UI provides buttons that call these endpoints with `fetch()`. Every
action requires a confirmation dialog before execution.

### Mark Task Blocked

```
POST /wf/:workflow_id/tasks/:task_id/human-status
Content-Type: application/json

{
  "status": "blocked",
  "notes": "Operator: blocked pending design review"
}
```

UI flow:
1. Operator selects task in intervention panel
2. Clicks "Mark Blocked"
3. Optional notes textarea appears
4. Confirm dialog: "Mark task {name} as blocked?"
5. On success: event feed shows `human_status_blocked`, task card moves to
   pending_input column

### Unlock Task

```
POST /wf/:workflow_id/tasks/:task_id/unlock
Content-Type: application/json

{
  "actor": "operator",
  "reason": "Executor appears stuck, manual recovery"
}
```

UI flow:
1. Operator selects a locked task
2. Clicks "Unlock"
3. Confirm dialog: "Unlock task {name}? Current owner: {locked_by}"
4. On success: lock indicator clears, event feed shows `task_unlocked`
5. On denial (healthy owner): toast shows "Unlock denied: owner is healthy"

### Recover Stale Locks

```
POST /wf/:workflow_id/recover-stale-locks
Content-Type: application/json

{
  "stale_before": "2026-03-21T14:20:00.000Z"
}
```

UI flow:
1. Operator clicks "Recover Stale Locks" (workflow-scoped)
2. Board computes `stale_before` as `now - 10 minutes` by default
3. Confirm dialog: "Recover stale locks older than 10 minutes?"
4. Response shows recovered count and any tasks blocked by live ownership
5. Event feed shows `task_lock_recovered` for each recovered task

### Retry Failed Task

```
POST /wf/:workflow_id/tasks/:task_id/retry
Content-Type: application/json

{
  "actor": "operator",
  "force": false
}
```

UI flow:
1. Operator selects a failed/timeout task
2. Clicks "Retry"
3. Confirm dialog: "Retry task {name}? Attempt {n+1}/{max}"
4. If retry limit reached, dialog offers "Force retry?" checkbox
5. On success: task card moves back to pending column

### Reassign Task

Reassignment is a two-step flow using existing endpoints:

1. Unlock the task: `POST /wf/:id/tasks/:tid/unlock`
2. Update executor assignment: `PATCH /wf/:id/tasks/:tid` with new
   `executor_id`
3. Re-dispatch: `POST /wf/:id/dispatch` with `task_id` and `executor_id`

The board UI combines these into a single "Reassign" button with an executor
dropdown. The board executes the three calls sequentially and reports the
aggregate result.

## API Surface

### New Endpoints (Phase 4)

#### `GET /wf/board-state`

Purpose: single-fetch aggregation for the board UI.

Query parameters:
- `workflow_id` (optional): filter tasks and events to a specific workflow
- `event_limit` (optional, default 50): max recent events to return

Response: see Board-State Aggregation Endpoint section above.

Implementation: calls `wfStore.listWorkflows()`, `wfStore.listExecutors()`,
`wfStore.listTasks()`, `wfStore.listEvents()`, and computes stale indicators
in-memory. No new SQL queries beyond what individual endpoints already use.

#### `GET /board`

Purpose: serve the static board HTML.

Behavior: returns `cli-bridge/board/index.html` with `Content-Type: text/html`.

#### `GET /board/:file`

Purpose: serve static board assets (JS, CSS).

Behavior: serves files from `cli-bridge/board/` with appropriate MIME types.
Only serves files with extensions `.html`, `.js`, `.css`, `.svg`, `.png`.
Returns 404 for anything else (no directory traversal).

### Existing Endpoints Used By Board (No Changes)

Read surface:
- `GET /wf` — workflow list
- `GET /wf/:id` — workflow detail
- `GET /wf/:id/status` — workflow status summary
- `GET /wf/:id/tasks` — task list
- `GET /wf/:id/tasks/:task_id` — task detail
- `GET /wf/:id/events` — event list
- `GET /wf/executors` — executor list
- `GET /wf/executors/:id` — executor detail

Intervention surface:
- `POST /wf/:id/tasks/:task_id/human-status` — mark blocked/done
- `POST /wf/:id/tasks/:task_id/unlock` — manual unlock (Phase 2)
- `POST /wf/:id/recover-stale-locks` — batch stale recovery (Phase 2)
- `POST /wf/:id/tasks/:task_id/retry` — retry failed task
- `PATCH /wf/:id/tasks/:task_id` — update executor assignment
- `POST /wf/:id/dispatch` — re-dispatch after reassignment

## Event Contract

Phase 4 does not introduce new event types. All intervention actions produce
events through the existing endpoints they call:

| Board Action | Endpoint Called | Event Type Produced |
| --- | --- | --- |
| Mark Blocked | `POST .../human-status` | `human_status_blocked` |
| Unlock | `POST .../unlock` | `task_unlocked` or `task_unlock_denied` |
| Recover Stale | `POST .../recover-stale-locks` | `task_lock_recovered` (per task) |
| Retry | `POST .../retry` | `task_retried` |
| Reassign (unlock) | `POST .../unlock` | `task_unlocked` |
| Reassign (dispatch) | `POST .../dispatch` | `task_dispatched` + `task_lock_acquired` |

The board distinguishes operator-initiated events by the `actor` field. All
board intervention calls set `actor: "operator"` in the request body. This
allows the event feed to highlight operator actions with a distinct visual
treatment.

Events the board displays but does not produce:

- `workflow_created`
- `task_created`
- `task_dispatched`
- `task_completed`
- `task_failed`
- `task_timeout`
- `task_pending_input`
- `task_auto_retried`
- `task_lock_acquired`
- `task_dependency_satisfied`

## Implementation Seams

### Primary runtime files

1. `cli-bridge/server.js` — mount `/board` and `/board/:file` static routes,
   mount `/wf/board-state` aggregation route
2. `cli-bridge/workflow-router.js` — add `GET /wf/board-state` handler that
   aggregates existing store queries
3. New directory: `cli-bridge/board/` — static HTML/JS/CSS files

### New files

1. `cli-bridge/board/index.html` — main board page, includes inline CSS and
   script tag loading `board.js`
2. `cli-bridge/board/board.js` — all board logic: polling, rendering,
   intervention actions, DOM manipulation
3. `cli-bridge/board/board.css` — optional external stylesheet (can be inline
   in index.html for simplicity)

### Expected server.js work

1. Add static file serving for `/board` and `/board/*` paths
2. Mount before the `/wf` handler so `/board` does not fall through to the
   workflow router
3. MIME type map: `.html` → `text/html`, `.js` → `text/javascript`,
   `.css` → `text/css`, `.svg` → `image/svg+xml`, `.png` → `image/png`
4. Security: reject paths containing `..` to prevent directory traversal

```javascript
// server.js — board route mounting (before /wf handler)
if (pathname === '/board' || pathname === '/board/') {
  const html = fs.readFileSync(
    path.join(__dirname, 'board', 'index.html')
  );
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(html);
  return;
}
if (pathname.startsWith('/board/')) {
  const file = pathname.slice('/board/'.length);
  if (file.includes('..')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  // serve static file with MIME detection
}
```

### Expected workflow-router.js work

1. Add handler for `GET /wf/board-state` before the `wfIdMatch` regex
   (otherwise `/wf/board-state` would match as a workflow ID)
2. Handler calls existing store methods and computes stale indicators
3. No new store methods needed — all data is available from existing queries

```javascript
// workflow-router.js — board-state handler
if (path === '/wf/board-state' && method === 'GET') {
  const workflowId = url.searchParams?.get('workflow_id') || undefined;
  const eventLimit = parseInt(
    url.searchParams?.get('event_limit') || '50', 10
  );

  const workflows = wfStore.listWorkflows();
  const executors = wfStore.listExecutors();

  // Collect tasks (all or filtered by workflow)
  let tasks = [];
  const targetWorkflows = workflowId
    ? workflows.filter(w => w.id === workflowId)
    : workflows;
  for (const wf of targetWorkflows) {
    tasks.push(...wfStore.listTasks(wf.id));
  }

  // Collect recent events
  let recentEvents = [];
  for (const wf of targetWorkflows) {
    recentEvents.push(...wfStore.listEvents(wf.id, { limit: eventLimit }));
  }
  recentEvents.sort((a, b) => b.id - a.id);
  recentEvents = recentEvents.slice(0, eventLimit);

  // Compute stale indicators
  const now = Date.now();
  const STALE_LOCK_MS = 10 * 60 * 1000;
  const OFFLINE_MS = 5 * 60 * 1000;

  const staleLocks = tasks
    .filter(t => t.locked_at && (now - new Date(t.locked_at).getTime()) > STALE_LOCK_MS)
    .map(t => t.id);

  const offlineExecutors = executors
    .filter(e => e.status === 'offline' ||
      (e.last_seen_at && (now - new Date(e.last_seen_at).getTime()) > OFFLINE_MS))
    .map(e => e.id);

  const timedOutTasks = tasks
    .filter(t => t.status === 'timeout')
    .map(t => t.id);

  // Enrich workflows with task summaries
  const enrichedWorkflows = workflows.map(wf => ({
    ...wf,
    task_summary: wfStore.getWorkflowStatus(wf.id)?.task_summary || {},
  }));

  // Enrich executors with active task counts
  const enrichedExecutors = executors.map(e => ({
    ...e,
    active_task_count: tasks.filter(
      t => t.executor_id === e.id && !['done', 'failed'].includes(t.status)
    ).length,
    is_leased: !!(e.config?.lease_ttl_ms || e.config?.owner_workflow_id),
  }));

  return sendJSON(res, 200, {
    timestamp: new Date().toISOString(),
    workflows: enrichedWorkflows,
    executors: enrichedExecutors,
    tasks,
    recent_events: recentEvents,
    stale_indicators: {
      stale_locks: staleLocks,
      offline_executors: offlineExecutors,
      timed_out_tasks: timedOutTasks,
    },
  });
}
```

### Expected board.js structure

```javascript
// board.js — high-level module structure
const Board = {
  state: { workflows: [], executors: [], tasks: [], events: [] },
  selectedWorkflowId: null,
  pollInterval: 5000,
  pollTimer: null,

  async init() {
    this.bindEvents();
    await this.refresh();
    this.startPolling();
  },

  async refresh() {
    const params = new URLSearchParams();
    if (this.selectedWorkflowId) {
      params.set('workflow_id', this.selectedWorkflowId);
    }
    const res = await fetch(`/wf/board-state?${params}`);
    const data = await res.json();
    this.state = data;
    this.render();
  },

  render() {
    this.renderWorkflows();
    this.renderExecutors();
    this.renderTasks();
    this.renderEvents();
    this.renderStaleIndicators();
  },

  // Intervention methods
  async markBlocked(workflowId, taskId, notes) { /* POST */ },
  async unlockTask(workflowId, taskId) { /* POST */ },
  async recoverStaleLocks(workflowId) { /* POST */ },
  async retryTask(workflowId, taskId) { /* POST */ },
  async reassignTask(workflowId, taskId, newExecutorId) { /* 3-step */ },
};

document.addEventListener('DOMContentLoaded', () => Board.init());
```

## Adjacency Boundaries

Phase 4 should consume but not absorb earlier-phase work:

1. Board reads lock metadata (`locked_by`, `lock_session_id`, `locked_at`)
   but does not define lock semantics — Phase 2 owns those
2. Board displays executor lifecycle state (`status`, `last_seen_at`,
   `is_leased`) but does not manage executor lifecycle — Phase 3 owns that
3. Board calls `POST .../unlock` and `POST .../recover-stale-locks` but does
   not implement the liveness checks — Phase 2 router logic owns those
4. Board displays dependency relationships (`depends_on`) and
   `task_dependency_satisfied` events but does not evaluate dependency
   satisfaction — Phase 2 completion path owns that

Phase 4 should also avoid opening future-phase scope:

1. Board does not implement SSE push — polling is sufficient for MVP
2. Board does not implement authentication — localhost-only access is
   acceptable for the initial release
3. Board does not implement workflow creation or task creation — those are
   orchestrator responsibilities
4. Board does not implement executor registration — that is an admin/bootstrap
   responsibility
5. Board does not replace CLI workflow commands (`openclaw wf status`, etc.) —
   CLI and board coexist as parallel read surfaces

Phase 4 should not re-open settled Phase 1 decisions:

1. Keep `openclaw.coordination.v1` as the canonical protocol version
2. Do not invent board-specific status vocabulary — use the same status values
   the store enforces
3. Do not create a second event log — all events flow through `wf_events`

## Verification

### Automated tests

```bash
node --test \
  cli-bridge/test/board-state.test.js \
  cli-bridge/test/board-static.test.js
```

Required assertions for `board-state.test.js`:

1. `GET /wf/board-state` returns 200 with all expected top-level keys
2. `workflows` array includes `task_summary` for each workflow
3. `executors` array includes `active_task_count` and `is_leased`
4. `stale_indicators.stale_locks` correctly identifies tasks with old locks
   and offline owners
5. `stale_indicators.offline_executors` correctly identifies executors with
   stale `last_seen_at`
6. `workflow_id` query parameter filters tasks and events correctly
7. `event_limit` query parameter caps the event count

Required assertions for `board-static.test.js`:

1. `GET /board` returns 200 with `Content-Type: text/html`
2. `GET /board/board.js` returns 200 with `Content-Type: text/javascript`
3. `GET /board/board.css` returns 200 with `Content-Type: text/css`
4. `GET /board/../server.js` returns 403 (directory traversal blocked)
5. `GET /board/nonexistent.js` returns 404

### Manual browser verification

1. Start cli-bridge: `node cli-bridge/server.js`
2. Open `http://localhost:9090/board` in a browser
3. Verify all five panels render (workflows, executors, tasks, events,
   intervention)
4. Create a test workflow via curl and verify it appears on next poll
5. Dispatch a task and verify the task card moves from pending to dispatched
6. Click "Mark Blocked" on a task and verify the event feed updates
7. Click "Unlock" on a task with a healthy owner and verify denial toast
8. Click "Recover Stale Locks" and verify recovered count display
9. Click "Retry" on a failed task and verify it returns to pending
10. Verify poll interval toggle changes refresh rate
11. Verify tab visibility pauses/resumes polling

### Supplemental grep check

```bash
rg -n "board-state|/board|board\.js|board\.css" \
  cli-bridge/server.js \
  cli-bridge/workflow-router.js \
  cli-bridge/board/
```

## Residual Risks

1. The `GET /wf/board-state` aggregation endpoint performs multiple store
   queries per call. With many workflows and tasks, this could become slow.
   Mitigation: the `workflow_id` filter reduces scope, and the poll interval
   is configurable. If performance becomes an issue, a materialized view or
   caching layer can be added later without changing the board contract.

2. The board serves static files without authentication. In the MVP this is
   acceptable because cli-bridge runs on localhost. If cli-bridge is ever
   exposed to a network, authentication must be added before the board is
   accessible. This is explicitly deferred and documented as a non-goal.

3. The stale lock detection in `board-state` uses wall-clock comparison
   (`Date.now()` vs `locked_at`). If the server clock drifts significantly,
   stale indicators may be inaccurate. This is the same risk the Phase 2
   stale recovery endpoint already carries and is not new to Phase 4.

4. The board's intervention panel executes reassignment as a 3-step sequence
   (unlock, patch, dispatch). If any step fails mid-sequence, the task may be
   left in an intermediate state (unlocked but not re-dispatched). Mitigation:
   the board should display the partial failure clearly and allow the operator
   to retry individual steps.

5. Vanilla JS rendering without a virtual DOM means the board re-renders all
   panels on each poll. With large task counts (100+), this could cause
   visible flicker. Mitigation: differential rendering (compare previous
   state, only update changed DOM nodes) is specified in the design. If that
   proves insufficient, a lightweight DOM diffing library can be added without
   changing the architecture.

6. The `is_leased` detection relies on `config.lease_ttl_ms` or
   `config.owner_workflow_id` being present in the executor's config JSON.
   If Phase 3 changes how leased executors are identified, the board-state
   handler must be updated. This coupling is acceptable because both live in
   `cli-bridge` and share the same store.

# OpenClaw Multi-Agent Control Plane Upgrade Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade the OpenClaw multi-agent ecosystem into a single control-plane architecture with a canonical coordination protocol, recoverable task ownership, safe leased coding executors, and a board/operator console.

**Architecture:** `cli-bridge` remains the only workflow/task/executor source of truth. The work is delivered in four phases: coordination protocol, task lock recovery, worktree-backed leased coding executors, and an operator board. Each phase must ship a runnable increment while preserving unified control-plane semantics.

**Tech Stack:** Node.js ESM, SQLite, tmux, git worktrees, CLI Bridge workflow APIs, OpenClaw bots/CLI agents, Markdown docs, browser-based operator surfaces

---

### Task 1: Freeze The Upgrade Scope And Program Contract

**Files:**
- Read: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`
- Create: `docs/plans/2026-03-20-openclaw-phase-1-agent-coordination-design.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/DEVELOPMENT-PLAN.md`

**Step 1: Write the failing doc checklist**

Create a checklist of missing control-plane and protocol statements that block Phase 1 from being executed by orchestration.

**Step 2: Run doc-gap verification**

Run: `rg -n "coordination protocol|control plane|leased executor|task lock|operator board" docs tasks`
Expected: existing docs do not yet fully describe the Phase 1 execution contract.

**Step 3: Write minimal documentation updates**

Add the smallest necessary design updates so the architecture docs explicitly state:

- `cli-bridge` is the single control plane
- the upgrade is phase-based
- protocol-first coordination is the Phase 1 objective

**Step 4: Verify docs are coherent**

Run: `rg -n "single control plane|agent coordination protocol|Phase 1" docs/ARCHITECTURE.md docs/DEVELOPMENT-PLAN.md docs/plans/2026-03-20-openclaw-phase-1-agent-coordination-design.md`
Expected: all three concepts appear consistently.

### Task 2: Define The Canonical Agent Coordination Protocol

**Files:**
- Create: `cli-bridge/docs/plans/2026-03-20-agent-coordination-protocol-design.md`
- Create: `cli-bridge/docs/plans/2026-03-20-agent-coordination-protocol-implementation.md`
- Modify: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`

**Step 1: Write the failing design checklist**

List the minimum protocol surfaces required for Phase 1:

- identity payload
- task ownership payload
- status vocabulary
- escalation path
- structured completion contract

**Step 2: Verify the protocol is not fully specified yet**

Run: `rg -n "acknowledged|in_progress|blocked|done|failed|completion payload|coordination protocol" cli-bridge docs tasks`
Expected: partial or missing protocol definitions.

**Step 3: Write the protocol design**

Define:

- task dispatch context
- required agent behaviors
- allowed status transitions
- completion payload structure
- non-goals for Phase 1

**Step 4: Verify the design is self-contained**

Run: `rg -n "identity|ownership|status|escalation|completion" cli-bridge/docs/plans/2026-03-20-agent-coordination-protocol-design.md`
Expected: all protocol dimensions are present.

### Task 3: Add Failing Tests For Coordination Injection

**Files:**
- Modify: `cli-bridge/test/workflow-adapters.test.js`
- Modify: `cli-bridge/test/workflow-router.test.js`
- Modify: `cli-bridge/test/workflow-e2e.test.js`

**Step 1: Write the failing tests**

Add tests that assert:

- dispatched CLI tasks include a canonical coordination block or structured coordination metadata
- the dispatch path preserves task ownership metadata
- the completion path accepts a structured result contract

**Step 2: Run tests to verify they fail**

Run: `node --test test/workflow-adapters.test.js test/workflow-router.test.js test/workflow-e2e.test.js`
Expected: FAIL because protocol injection/result contract are not implemented yet.

**Step 3: Write minimal implementation targets**

Document the exact adapter/router entrypoints that must change to make those tests pass.

**Step 4: Re-run to confirm failures are the intended ones**

Run: `node --test test/workflow-adapters.test.js test/workflow-router.test.js test/workflow-e2e.test.js`
Expected: FAIL only on coordination protocol assertions, not unrelated syntax/runtime errors.

### Task 4: Implement Phase 1 Coordination Injection

**Files:**
- Modify: `cli-bridge/workflow-adapters.js`
- Modify: `cli-bridge/workflow-router.js`
- Create: `cli-bridge/workflow-coordination.js`
- Modify: `cli-bridge/workflow-store.js`

**Step 1: Implement the minimal coordination builder**

Create a small helper that builds canonical coordination payloads from:

- workflow id
- task id
- executor id
- executor role
- write scope
- completion expectations

**Step 2: Inject coordination into CLI dispatch**

Update the CLI adapter to attach the protocol in a stable, inspectable way.

**Step 3: Accept structured completion payloads**

Update respond/completion handling to preserve:

- summary
- files changed
- tests run
- risks
- artifacts

**Step 4: Run the focused tests**

Run: `node --test test/workflow-adapters.test.js test/workflow-router.test.js test/workflow-e2e.test.js`
Expected: PASS

### Task 5: Add Phase 1 Verification And Regression Coverage

**Files:**
- Modify: `cli-bridge/test/workflow-store.test.js`
- Modify: `cli-bridge/test/workflow-e2e.test.js`
- Create: `cli-bridge/docs/plans/2026-03-20-phase-1-verification.md`

**Step 1: Add regression cases**

Cover:

- missing optional completion fields
- preserved structured completion metadata
- stable dispatch protocol generation

**Step 2: Run the full Phase 1 test set**

Run: `node --test test/workflow-store.test.js test/workflow-adapters.test.js test/workflow-router.test.js test/workflow-e2e.test.js test/workflow-executor-lifecycle.test.js`
Expected: PASS

**Step 3: Write verification notes**

Capture what was verified, what remains deferred to Phase 2+, and any residual risks.

**Step 4: Verify verification notes reference real evidence**

Run: `rg -n "verified|deferred|risk" cli-bridge/docs/plans/2026-03-20-phase-1-verification.md`
Expected: all three categories are present.

### Task 6: Phase 2 Plan - Workflow Task Lock + Stale Lock Recovery

**Files:**
- Create: `docs/plans/2026-03-20-openclaw-phase-2-task-locks.md`
- Modify: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`

**Step 1: Define the failing plan checklist**

List missing state and recovery behavior:

- task owner
- lock timestamp
- stale detection signal
- safe unlock criteria

**Step 2: Verify missing implementation surface**

Run: `rg -n "locked_by|locked_at|stale lock|task ownership" cli-bridge docs`
Expected: task lock semantics are not fully implemented yet.

**Step 3: Write the Phase 2 plan**

Specify store changes, workflow semantics, stale recovery triggers, and verification.

**Step 4: Verify the phase plan is orchestration-ready**

Run: `rg -n "store|lock|recovery|verification" docs/plans/2026-03-20-openclaw-phase-2-task-locks.md`
Expected: all implementation dimensions are present.

### Task 7: Phase 3 Plan - Worktree-Backed Leased Coding Executors

**Files:**
- Create: `docs/plans/2026-03-20-openclaw-phase-3-worktree-executors.md`
- Modify: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`

**Step 1: Define the failing plan checklist**

List missing capabilities:

- dynamic coding executor creation
- worktree lifecycle
- executor-to-worktree linkage
- cleanup linkage

**Step 2: Verify missing implementation surface**

Run: `rg -n "worktree|leased coding executor|managed_session_id|owner_workflow_id" cli-bridge docs`
Expected: leased lifecycle exists partially, but worktree-backed coding execution is not fully planned or implemented.

**Step 3: Write the Phase 3 plan**

Specify:

- worktree provisioning
- dispatch routing
- cleanup
- safety boundaries

**Step 4: Verify the phase plan is orchestration-ready**

Run: `rg -n "worktree|cleanup|verification|safety" docs/plans/2026-03-20-openclaw-phase-3-worktree-executors.md`
Expected: all implementation dimensions are present.

### Task 8: Phase 4 Plan - Board / Operator Console

**Files:**
- Create: `docs/plans/2026-03-20-openclaw-phase-4-operator-console.md`
- Modify: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`

**Step 1: Define the failing plan checklist**

List missing operator surfaces:

- workflow board
- executor board
- lock/stale indicators
- intervention actions

**Step 2: Verify missing implementation surface**

Run: `rg -n "board|operator console|dashboard|intervention" cli-bridge docs`
Expected: no unified operator console plan yet.

**Step 3: Write the Phase 4 plan**

Specify:

- state materialization
- UI scope
- intervention commands
- browser verification path

**Step 4: Verify the phase plan is orchestration-ready**

Run: `rg -n "dashboard|materialized|intervention|browser" docs/plans/2026-03-20-openclaw-phase-4-operator-console.md`
Expected: all operator-console dimensions are present.

### Task 9: Program-Level Integration And Execution Handoff

**Files:**
- Modify: `tasks/prd-openclaw-multi-agent-control-plane-upgrade.md`
- Modify: `docs/DEVELOPMENT-PLAN.md`
- Modify: `docs/plans/2026-03-20-openclaw-multi-agent-control-plane-upgrade-implementation-plan.md`

**Step 1: Consolidate phase dependencies**

Explicitly link:

- Phase 1 -> Phase 2
- Phase 2 -> Phase 3
- Phase 3 -> Phase 4

**Step 2: Add orchestration execution guidance**

Document which phases are suitable for:

- multiple Codex workers
- durable codex executors
- human review gates

**Step 3: Run cross-doc consistency checks**

Run: `rg -n "Phase 1|Phase 2|Phase 3|Phase 4|control plane|coordination protocol" tasks/prd-openclaw-multi-agent-control-plane-upgrade.md docs/DEVELOPMENT-PLAN.md docs/plans/2026-03-20-openclaw-multi-agent-control-plane-upgrade-implementation-plan.md`
Expected: phase naming and control-plane language are consistent.

**Step 4: Final verification**

Run: `node --check cli-bridge/server.js && node --check cli-bridge/workflow-router.js`
Expected: PASS

---

## Program-Level Integration

### Phase Dependencies

```
Phase 1 (Agent Coordination Protocol)
  └─→ Phase 2 (Task Lock + Stale Recovery)
       └─→ Phase 3 (Worktree-Backed Leased Coding Executors)
            └─→ Phase 4 (Operator Board / Console)
```

Each phase depends on its predecessor:

- **Phase 1 → Phase 2**: Phase 2 lock semantics build on the coordination
  protocol and structured payloads defined in Phase 1. Lock release uses the
  same completion path that Phase 1 standardized.
- **Phase 2 → Phase 3**: Phase 3 worktree executors acquire task locks through
  the Phase 2 dispatch path. Stale recovery and liveness evaluation from Phase
  2 are reused for worktree-backed executors.
- **Phase 3 → Phase 4**: Phase 4 board displays worktree metadata, executor
  liveness state, and capacity information that Phase 3 introduces. The
  liveness endpoint from Phase 3 feeds the board's executor fleet panel.

### Plan Document Registry

| Phase | Plan Document |
| --- | --- |
| Phase 1 | `docs/plans/2026-03-20-openclaw-phase-1-agent-coordination-design.md` |
| Phase 2 | `docs/plans/2026-03-20-openclaw-phase-2-task-locks.md` |
| Phase 3 | `docs/plans/2026-03-20-openclaw-phase-3-worktree-executors.md` |
| Phase 4 | `docs/plans/2026-03-20-openclaw-phase-4-operator-console.md` |

### Orchestration Execution Guidance

| Phase | Suitable For | Workers | Human Gate |
| --- | --- | --- | --- |
| Phase 1 | Sequential Codex execution | 1 worker | Review after verification notes |
| Phase 2 | Partial parallel (store + router) | 2 workers | Review after E2E test pass |
| Phase 3 | Partial parallel (lifecycle + router) | 2 workers | Review after worktree E2E |
| Phase 4 | Parallel (API + UI) | 2 workers | Review after browser demo |

### Cross-Document Consistency Contract

The following terms must be used consistently across all documents:

- **Control plane**: always refers to `cli-bridge`
- **Coordination protocol**: always `openclaw.coordination.v1`
- **Status vocabulary**: `acknowledged`, `in_progress`, `blocked`, `done`, `failed`
- **Phase naming**: "Phase 1", "Phase 2", "Phase 3", "Phase 4" (not "stage" or "step")
- **Executor lifecycle**: "leased" vs "persistent" (not "ephemeral" vs "permanent")
- **Lock events**: `task_lock_acquired`, `task_unlock_denied`, `task_unlocked`, `task_lock_recovered`

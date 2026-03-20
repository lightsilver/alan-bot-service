# PRD: OpenClaw Multi-Agent Control Plane Upgrade

## 1. Introduction

OpenClaw currently has multiple strong pieces that can work together, but they do not yet behave like one unified multi-agent operating system.

The current foundation already includes:

- `cli-bridge` as a durable workflow runtime and executor registry
- OpenClaw bots and CLI agents as heterogeneous executors
- local and remote coding agents with different execution models
- existing tmux/session infrastructure
- emerging orchestration patterns inside repo skills and workflow API usage

The problem is not that the system cannot run. The problem is that the ecosystem still lacks one explicit, unified architecture for:

- who is the control plane
- how agents coordinate
- how tasks are locked, reassigned, and recovered
- how coding executors are isolated and reclaimed
- how humans supervise the swarm with a stable operator surface

This PRD defines a staged upgrade of the full OpenClaw multi-agent ecosystem. The target state is:

```text
single control plane
-> single coordination protocol
-> explicit task ownership and stale recovery
-> safe leased coding executors with worktree isolation
-> operator-facing board and observability layer
```

This PRD is primarily written for orchestration-driven execution. Human engineers should still be able to use it directly, but the default assumption is that future implementation work will be carried out via coordinated Codex / Claude Code / Gemini / bot execution under `cli-bridge`.

## 2. Goals

- Establish `cli-bridge` as the single control plane for OpenClaw multi-agent orchestration.
- Define one canonical agent coordination protocol that all CLI agents, bots, and future executors can follow.
- Add explicit workflow task ownership, locking, stale lock recovery, and executor liveness-aware recovery.
- Introduce safe worktree-backed leased coding executors that can scale up and be reclaimed safely.
- Add an operator-facing board/console layer that reflects control-plane truth instead of inventing a second runtime.
- Make every phase deliver a runnable, verifiable increment while preserving the unified architecture.

## 3. User Stories

### US-001: Control Plane Authority
**Description:** As an orchestrator, I want one authoritative control plane so that all agents, tasks, executors, and workflow state converge on the same truth.

**Acceptance Criteria:**
- [ ] `cli-bridge` is documented and implemented as the only workflow/task/executor source of truth for the OpenClaw multi-agent ecosystem.
- [ ] No new feature in this upgrade writes competing orchestration truth into ad-hoc files or sidecar registries.
- [ ] Existing runtime docs explicitly distinguish control-plane truth from board/cache/materialized views.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-002: Agent Coordination Protocol
**Description:** As a spawned agent, I want a consistent coordination protocol so that I know how to accept work, report status, escalate blockers, and finish tasks without custom instructions every time.

**Acceptance Criteria:**
- [ ] A canonical coordination protocol is defined for CLI agents, bots, and human-supervised executors.
- [ ] The protocol includes identity, ownership, status reporting, escalation, and completion rules.
- [ ] `cli-bridge` can attach or inject the protocol context into dispatched tasks.
- [ ] Agents can report `acknowledged`, `in_progress`, `blocked`, `done`, and `failed` through a consistent path.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-003: Task Ownership Locking
**Description:** As an orchestrator, I want task ownership and locks so that two executors do not silently work the same task and overwrite each other.

**Acceptance Criteria:**
- [ ] Workflow tasks support ownership metadata and lock state.
- [ ] A task entering active execution records lock owner and lock timestamp.
- [ ] Reassignment rules are explicit and auditable.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-004: Stale Lock Recovery
**Description:** As an orchestrator, I want stale task locks to be recoverable so that dead executors do not permanently block workflows.

**Acceptance Criteria:**
- [ ] The system detects stale task locks using executor liveness and/or lease expiry.
- [ ] Stale lock recovery is safe and logged.
- [ ] Recovery does not unlock tasks still owned by healthy executors.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-005: Leased Coding Executors
**Description:** As an orchestrator, I want to create extra coding executors on demand so that the system can scale beyond the baseline registered CLIs.

**Acceptance Criteria:**
- [ ] New coding executors can be registered dynamically when registered capacity is insufficient.
- [ ] Dynamically created coding executors are marked as `leased` and `managed`.
- [ ] Leased executors have idle TTL and hard TTL.
- [ ] Persistent/unmanaged executors are never automatically reclaimed by leased cleanup.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-006: Worktree-Backed Isolation
**Description:** As a coding executor, I want an isolated worktree so that I can make changes without colliding with other executors in the same repo.

**Acceptance Criteria:**
- [ ] Coding executors can be launched with isolated git worktrees.
- [ ] Worktree ownership is traceable to workflow id and executor id.
- [ ] Worktree cleanup is tied to executor cleanup rules.
- [ ] Worktree lifecycle supports checkpoint/finalization before cleanup.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-007: Safe Executor Reclamation
**Description:** As an operator, I want unused leased executors to be reclaimed safely so that orchestration cannot gradually exhaust machine memory or process slots.

**Acceptance Criteria:**
- [ ] Workflow completion triggers cleanup for workflow-owned leased executors.
- [ ] Background reaper cleans up expired leased executors only when they are eligible.
- [ ] Cleanup only targets managed leased executors with verifiable ownership.
- [ ] Human-opened or unmanaged CLI sessions are never auto-killed by heuristic matching.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-008: Agent Liveness Registry
**Description:** As a recovery system, I want explicit executor/session liveness state so that cleanup and stale recovery do not depend on guessing.

**Acceptance Criteria:**
- [ ] Executor liveness is queryable from control-plane state.
- [ ] Session ownership and managed handles are recorded for managed leased executors.
- [ ] Recovery logic uses explicit handles instead of process-name guessing.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-009: Orchestration-Friendly Result Contract
**Description:** As an orchestrator, I want structured task completion payloads so that downstream agents and humans can reliably consume outputs.

**Acceptance Criteria:**
- [ ] The task result contract supports summary, changed files, artifacts, tests run, and risk notes.
- [ ] Completion metadata is available through control-plane APIs/events.
- [ ] Agents can hand off structured outputs to later workflow stages without manual transcript parsing.
- [ ] Typecheck/lint/tests for touched modules pass.

### US-010: Operator Board
**Description:** As a human operator, I want a board that reflects the real swarm state so that I can supervise workflows without reading raw logs or the filesystem directly.

**Acceptance Criteria:**
- [ ] A board or console materializes workflow, executor, task, and lock state from control-plane truth.
- [ ] The board distinguishes persistent vs leased executors, active locks, and blocked/stale work.
- [ ] The board does not introduce a second orchestration state source.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-011: Operator Intervention
**Description:** As a human operator, I want to intervene in a running workflow so that I can unblock, redirect, or stop execution safely.

**Acceptance Criteria:**
- [ ] Operators can inspect workflow status and task ownership.
- [ ] Operators can mark tasks blocked, reassign tasks, or trigger cleanup through the control plane.
- [ ] Intervention actions are logged as workflow events.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-012: Phase-Based Delivery
**Description:** As a program owner, I want the upgrade split into executable phases so that swarm execution can deliver value incrementally instead of waiting for one big rewrite.

**Acceptance Criteria:**
- [ ] The upgrade is split into four implementation phases with explicit dependencies.
- [ ] Each phase has clear inputs, outputs, and exit criteria.
- [ ] Each phase can be executed by orchestration independently.
- [ ] Typecheck/lint/tests for touched modules pass.

## 4. Functional Requirements

- FR-1: `cli-bridge` must remain the single workflow/task/executor source of truth for the upgraded OpenClaw multi-agent ecosystem.
- FR-2: The system must define one canonical agent coordination protocol for CLI agents, bots, and human-supervised executors.
- FR-3: The control plane must attach coordination context to dispatched tasks in a structured and inspectable form.
- FR-4: Workflow tasks must support ownership, lock metadata, and lock lifecycle transitions.
- FR-5: The system must support stale lock recovery based on explicit executor/session liveness and/or lease expiry.
- FR-6: The system must support dynamic registration of leased coding executors when baseline executor capacity is insufficient.
- FR-7: Leased coding executors must be explicitly marked as managed and reclaimable.
- FR-8: Managed leased executors must support idle TTL and hard TTL, with cleanup tied to control-plane ownership.
- FR-9: The system must never auto-clean persistent or unmanaged executors.
- FR-10: Coding executors must support isolated git worktree execution mode.
- FR-11: Worktree metadata must be linked to workflow id, executor id, and cleanup lifecycle.
- FR-12: Executor cleanup must close managed sessions, release resources, and delete registry state only for eligible leased executors.
- FR-13: The system must expose structured task result metadata suitable for downstream orchestration.
- FR-14: The operator board must materialize state from control-plane truth instead of maintaining a separate execution registry.
- FR-15: The operator board must show workflow status, task status, executor class, task locks, blocked tasks, and cleanup eligibility.
- FR-16: Human operators must be able to intervene through control-plane-compatible actions such as block, reassign, cleanup, or terminate.
- FR-17: The upgrade roadmap must be decomposed into four phases that can be executed independently by orchestration.

## 5. Phase Plan

### Phase 1: Agent Coordination Prompt / Skill

**Objective:** Standardize how agents behave under orchestration.

**In Scope:**
- canonical coordination protocol
- dispatch-time protocol injection
- structured status vocabulary
- structured completion payload expectations

**Exit Criteria:**
- all newly orchestrated CLI tasks receive the coordination protocol
- protocol vocabulary is documented and testable
- agents can acknowledge/block/complete in a standardized way

### Phase 2: Workflow Task Lock + Stale Lock Recovery

**Objective:** Make task ownership explicit and recoverable.

**In Scope:**
- task lock metadata
- lock acquisition/release
- stale lock recovery
- liveness-aware task recovery

**Exit Criteria:**
- no task can be silently executed concurrently by multiple executors without visible ownership conflict
- stale locks can be reclaimed safely
- recovery emits visible control-plane events

### Phase 3: Worktree-Backed Leased Coding Executors

**Objective:** Scale coding executor capacity safely.

**In Scope:**
- dynamic leased executor creation
- worktree-backed coding isolation
- managed session ownership
- cleanup on workflow completion or TTL expiry

**Exit Criteria:**
- coding executors can be burst-created on demand
- each coding executor can operate in an isolated worktree
- cleanup never kills unmanaged human sessions

### Phase 4: Board / Operator Console

**Objective:** Give humans a stable supervision surface over the unified control plane.

**In Scope:**
- workflow dashboard
- executor dashboard
- lock and stale-state visualization
- operator intervention actions

**Exit Criteria:**
- board reflects real control-plane truth
- operators can supervise and intervene without filesystem spelunking
- board supports orchestration-centric workflows, not just local debugging

## 6. Non-Goals

- Rewriting `Alan behavior kernel` or changing `soulvai2` domain/kernel architecture as part of this upgrade.
- Replacing `cli-bridge` with a filesystem-first swarm runtime like ClawTeam.
- Replacing `cli-bridge` with a desktop-local PTY orchestrator like golutra.
- Building a fully autonomous “CEO agent” layer in this PRD.
- Solving every OpenClaw bot feature or product-surface inconsistency unrelated to multi-agent control-plane unification.
- Cleaning all legacy `/api/v1` and `/soulvai/*` surfaces unless they are directly required by the upgraded control-plane architecture.

## 7. Design Considerations

- The upgrade should preserve the existing architectural principle that control-plane truth is explicit and inspectable.
- The system should distinguish runtime truth from dashboard/materialized views.
- Agent ergonomics matter: if the coordination protocol is too abstract, orchestration quality will collapse even if the APIs are correct.
- Operator surfaces should optimize for supervision, exception handling, and intervention, not just aesthetics.

## 8. Technical Considerations

- Existing `cli-bridge` workflow APIs and workflow store should be extended rather than bypassed.
- Executor lifecycle metadata should remain auditable and machine-readable.
- Cleanup code must act only on explicit managed handles, never on process-name heuristics.
- Worktree lifecycle needs to coexist with dirty repos and parallel human activity.
- Operator board state should be derived from workflow/executor/task APIs or materialized projections produced from them.
- Task lock recovery must integrate executor liveness and lease semantics rather than introducing a separate ad-hoc heartbeat system without ownership linkage.

## 9. Success Metrics

- 100% of new orchestrated tasks execute under the canonical coordination protocol.
- 0 known cases where stale task ownership remains unrecoverable after executor death or lease expiry.
- 0 known cases where automated cleanup kills unmanaged human-opened CLI sessions.
- Dynamic leased coding executors can be created and reclaimed without registry/process leaks.
- A human operator can inspect workflow/task/executor state and intervene using the board/operator console.
- Each phase produces a runnable increment verified through orchestration-oriented tests or demos.

## 10. Open Questions

- Should task locks live entirely inside `wf_tasks`, or should there be a dedicated lock model if concurrency patterns become more complex?
- Should worktree-backed leased executors be limited to coding roles only, or should review/test roles be able to opt in later?
- Should the operator console live inside the current ecosystem as a new UI surface, or should it first start as a minimal board backed by existing APIs?
- How much of the agent coordination protocol should be injected as prompt text vs attached as structured metadata?
- Should future remote executors reuse the same `leased/persistent` lifecycle model unchanged, or require a second lease tier for remote infrastructure?

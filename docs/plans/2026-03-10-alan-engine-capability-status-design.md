# Alan Engine Capability Status Document Design

## Goal

Create one canonical document that tells other Alan-based product/frontend/AI implementation partners:
- which engine capabilities already exist
- which capabilities are stable vs. in progress vs. planned
- which TODO items are explicitly owned by the mainline
- which areas should not be reimplemented in parallel

The document is not a changelog and not a raw internal TODO list. It is a capability-status and coordination document aligned to the main behavior-engine spec.

## Why this is needed

The repository contains both the engine and multiple product/frontend/backend implementations built around it. Without a canonical status document, other branches or online teams can easily misread silence as missing ownership and start building duplicate implementations.

The document needs to solve two problems at once:
1. inform integrators what the engine currently provides
2. prevent duplicated development by showing which items are already implemented, in progress, or planned on the mainline

## Recommended approach

### Approach A: plain progress tracker
Reject.
A simple completed/in-progress/todo checklist is not enough for external integrators. It does not explain what is safe to depend on, what is experimental, or how the engine relates to the product implementations in `main`.

### Approach B: capability status + integration guidance (recommended)
This is the best fit.

The document should combine:
- engine positioning
- capability status by subsystem
- explicit TODO ownership
- integration guidance for downstream implementations
- update rules tied to checkpoints, not every commit

### Approach C: full versioned public contract registry
Too heavy for now.
This may be the future destination, but it would over-design the current stage. We first need one trustworthy, readable status document.

## Document audience

Primary audience:
- other AI partners or teams building products on top of Alan
- frontend/backend implementers reading `main` and trying to understand the current engine surface

Secondary audience:
- mainline maintainers using it as a checkpoint summary
- reviewers who need a quick PRD-aligned state snapshot

## Proposed document structure

### 1. Purpose
Explain:
- Alan is an engine
- the repository also contains multiple product/application implementations
- this document exists to describe the engine mainline, not every product implementation
- the main engine spec is the authority

### 2. Source of truth
List:
- the authoritative engine spec
- the current checkpoint plans that drove implementation
- the rule that mainline engine work follows the spec even if older product code differs

### 3. Capability status
Organize by subsystem with one of:
- Stable
- In Progress
- Planned
- Deferred

Examples:
- Behavior Kernel Foundations
- Limited Private-Chat Path
- Planner Decision Layer
- Control Plane / Bootstrap
- Public Life / Public Profile
- Debug / Observability
- Full Private-Chat Kernel Takeover
- Proactive Authorized on New Kernel

### 4. Implemented now
Explain what is already available and should not be reimplemented elsewhere.
Examples include:
- control-plane bootstrap convergence
- public-life SQLite persistence
- internal debug surface
- entry guard / limited enforcement / semantic risk gate
- planner act-resolution seam

### 5. In progress on mainline
Explain which items are actively under development and therefore should not be parallel-built on side branches.
Each item should state:
- current stage
- what is already done
- what is next
- whether downstream branches should depend on it yet

### 6. Planned / TODO
Explicitly list owned future work so downstream teams do not assume there is no plan.
Separate:
- Planned by Mainline
- Out of Scope / Do Not Parallelize Yet

### 7. Integration guidance
Tell downstream users:
- which surfaces are safe to depend on
- which are internal/debug-only
- which are experimental
- what should not be treated as long-term stable contract yet

### 8. Collaboration rules
Spell out:
- if a capability is marked In Progress or Planned by Mainline, do not independently reimplement without alignment
- if a capability appears missing, check this document before starting parallel work
- conflicts are resolved in favor of the main engine spec

### 9. Update policy
The document is updated:
- at checkpoint commits
- when capability state changes meaningfully
- when TODO ownership changes
- when integration guidance changes

It is not updated for every commit.

## File location

Recommended canonical path:
- `docs/engine/alan-engine-capability-status.md`

This keeps it separate from ephemeral implementation plans and makes the purpose obvious.

## Success criteria

This work succeeds if:
- another engineer can read the document and understand what the engine currently supports
- another branch can tell what not to reimplement
- TODO ownership is visible enough to reduce duplicate work
- the document clearly points back to the main engine spec as authority

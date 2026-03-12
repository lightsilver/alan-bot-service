# Alan Engine Capability Status

_Last updated: 2026-03-11_  
_Update cadence: checkpoint-based, not every commit_

## Purpose

Alan is an engine. This repository also contains multiple product/frontend/backend implementations built around Alan, especially on the online `main` branch. Those applications are important, but they are **not** the engine mainline itself.

This document exists to help other Alan-based implementation partners answer four questions quickly:
- what the engine mainline already provides
- what is stable enough to depend on
- what is still in progress on the mainline and should not be parallel-reimplemented
- what is explicitly planned/TODO so other branches do not assume there is no owner

## Source Of Truth

### Authoritative spec
- `docs/debug/specs/alan-behavior-engine-dev-spec.md`

### Current implementation checkpoints driving the new engine
- `docs/plans/2026-03-09-behavior-kernel-entry-guard-design.md`
- `docs/plans/2026-03-09-behavior-kernel-limited-entry-design.md`
- `docs/plans/2026-03-09-behavior-kernel-limited-validator-design.md`
- `docs/plans/2026-03-10-alan-engine-capability-status-design.md`
- `docs/plans/2026-03-11-retelling-user-return-design.md`
- `docs/plans/2026-03-11-retelling-social-return-design.md`
- `docs/plans/2026-03-11-repair-user-return-design.md`

### Conflict rule
If old product code, older frontend assumptions, or legacy Alan behavior conflicts with the new engine spec, the **new engine spec wins**.

## Capability Status

### Stable
- **Control Plane / Bootstrap**
  - Shared bootstrap flow exists and is used by runtime/public-profile/debug paths.
- **Public Life / Public Profile Persistence**
  - Public-life objects persist via SQLite.
  - Public-profile remains a projection/read-model rather than a second truth source.
- **Formal Internal Debug Surface**
  - Runtime/public-profile/control-plane debug routes exist.
- **Entry Guard Foundations**
  - Behavior kernel admission is explicit and auditable.
- **Limited Enforcement Safety Net**
  - Semantic risk gate
  - Content-frame mismatch gate for obvious expression-type drift
  - Fail-closed fallback
  - Trace/audit visibility

### In Progress
- **Limited Private-Chat Path**
  - `user_message` can enter the new behavior kernel in limited mode.
  - Behavior state, planner act resolution, semantic risk gate, and fallback enforcement are active.
- **Planner Decision Layer**
  - `ACT_TYPE_RULES`
  - `resolveActRule()` / `resolveActType()` / `resolveActRuleId()` / `resolveActRuleSummary()`
  - `ACT_PLAN_BUILDERS`
  - Ordered rule table is now a genuine decision seam rather than a thin `if/else` wrapper.
- **Signal-Driven And State-Aware Act Resolution**
  - Current mainline act resolution now recognizes:
    - retelling hook presence
    - repair signals / delayed repair
    - dismissive reply signals
    - strong boundary + low safety withdrawal cues
    - high accumulated rupture (`relationship_profile.rupture_load`)
    - recovery deltas (`rupture_load` decreasing while safety rises)
    - user-return windows that distinguish:
      - returned reply into an explicitly open rhythm
      - user-initiated return after the character last spoke

### Planned
- **Full Private-Chat Kernel Takeover**
  - The long-term goal is for the new kernel to become the real private-chat core, not only a limited enforcement layer.
- **Broader Planner Act Coverage**
  - More act types beyond the current implemented subset.
- **Further Planner Decision Enrichment**
  - More genuine behavior signals entering `ACT_TYPE_RULES`.
- **Engine Orchestration Extraction**
  - More limited-path orchestration should continue moving out of `engine.ts` as interfaces stabilize.

### Deferred
- **Proactive Authorized On New Kernel Mainline Path**
  - This remains later than `user_message` because proactive mistakes are more visible to users.
- **Legacy Frontend Compatibility As A Priority Driver**
  - Old frontend assumptions should not drive engine architecture changes.

## Implemented Now

The following are already on the engine mainline and should **not** be reimplemented in parallel elsewhere without alignment:

### Behavior Kernel Safety / Control
- Explicit `Behavior Kernel Entry Guard`
- Limited entry contract for `user_message`
- Semantic risk gate for passthrough replies
- Fail-closed fallback behavior
- Limited-path audit fields in `kernel_entry`

### Planner Decision Infrastructure
- Explicit ordered rule table: `ACT_TYPE_RULES`
- Single-source rule resolver: `resolveActRule()`
- Builder dispatch map: `ACT_PLAN_BUILDERS`
- Builder coverage test contract

### Implemented Limited-Path Behavior Differentiation
Current limited path can already distinguish and audit:
- `low_pressure_checkin`
- `repair_acknowledgement`
- `withdrawal_marker`
- `retelling_update` routing on the planner side
- relationship-driven withdrawal and recovery transitions based on accumulated rupture
- low-pressure contact that distinguishes:
  - reciprocal reply windows
  - user-initiated return after the character last spoke
  - reciprocity-wait and cooling cases
- retelling that distinguishes:
  - default retelling
  - ambient return
  - user-return ambient retelling
  - social-echo user-return retelling
  - brighter primary/high-pressure retelling
  - cooled retelling guards
- repair that distinguishes:
  - fragile recovery
  - settled recovery
  - ordinary warm repair
  - user-return warm repair
  - residual-hurt / cooldown / cooling guards

### Implemented Explainability / Audit Enrichment
Current limited audit surface now includes:
- richer `limited_decision_basis` state/relationship windows
- `limited_decision_summary`
- `limited_reason_family`
- `limited_stability_band`
- warmth / cooling provenance fields such as:
  - `warmth_buffer_kind`
  - `buffer_origin`
  - `cooling_guard_kind`

### Public Life / Public Profile / Control Plane
- Public-life bridge and SQLite persistence
- Public-profile read model / presence summary
- Control-plane bootstrap convergence
- Internal debug compare/runtime/public-profile routes

## In Progress On Mainline

These items are actively being developed on the mainline. Other branches should **not** assume they are unowned.

### Limited Private-Chat Path Expansion
**Current stage:** canary-grade, constrained, auditable  
**Already done:**
- limited entry
- rule-driven act selection
- semantic risk gate
- content-frame mismatch gate for obvious expression-type drift
- fallback templates and candidate filtering
- stance / act / rule audit fields
- limited content-frame audit
- limited decision-basis audit
- relationship-return aware explainability for:
  - low-pressure contact
  - retelling
  - repair
- retelling fallback variants that now distinguish:
  - understated observational return
  - warmer user-return retelling
  - social-echo middle-layer return
  - brighter primary/high return

**Next expected direction:**
- gradually let more real decision and recovery signals shape planner act selection
- continue moving from pure safety net behavior toward more genuine private-chat control
- expand content-frame use from audit-only into tighter but still deterministic expression control

**Do not parallel-build:**
- another planner routing layer
- another semantic risk gate
- another fallback enforcement stack

### Planner Decision Layer Evolution
**Current stage:** rule-table skeleton is real  
**Already done:**
- ordered rules
- readable rule summaries
- builder coverage contract

**Next expected direction:**
- broaden real signals
- later broaden act coverage

**Do not parallel-build:**
- a second planner matrix in another branch

## Planned / TODO

### Planned By Mainline
- full private-chat kernel takeover
- broader implemented act coverage in planner
- further signal-driven act resolution refinement
- proactive-authorized path on the new kernel after private-chat path stabilizes
- continued extraction of limited orchestration from `engine.ts`
- language parity improvements for non-English candidate variants where needed
- further relationship-aware enrichment of existing implemented act types before adding new act coverage

### Out Of Scope For Now
- changing engine architecture to preserve old frontend habits
- building separate planner/fallback/risk layers on side branches
- treating internal debug metadata as long-term public API contract

## Integration Guidance

### Safe To Depend On Now
- control-plane runtime/public-profile debug surfaces for internal debugging
- public-life persistence and public-profile projection behavior
- `kernel_entry` metadata on internal API v1 surfaces
- limited-path debug/audit fields for internal analysis
- limited content-frame and decision-basis metadata for internal debugging and partner alignment

### Use Carefully / Experimental
- limited private-chat path behavior fields
- planner decision rule metadata (`limited_rule_id`, `limited_rule_summary`)
- limited content-frame / decision-basis metadata
- any fields whose purpose is explicitly internal audit/debug rather than product contract

### Do Not Treat As Stable Public Contract Yet
- internal fallback enforcement details
- exact rule ids / summaries as public API guarantees
- internal audit surfaces on routes that are not explicitly external-facing

## Collaboration Rules

- If a capability is marked **In Progress** or **Planned By Mainline**, do **not** build a separate parallel implementation without alignment.
- If you think a capability is missing, check this document and the main engine spec before starting new work.
- If there is conflict between old product behavior and the new engine mainline, defer to the new engine spec.
- Reuse engine surfaces that already exist; do not assume silence means lack of ownership.

## Update Policy

This document is updated at **checkpoints**, not every commit.

Update it when:
- a mainline checkpoint commit lands
- a capability changes status (`In Progress -> Stable`, etc.)
- TODO ownership changes
- integration guidance changes

Do **not** update it for routine implementation churn that does not change capability state.

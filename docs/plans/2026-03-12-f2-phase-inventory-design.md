Date: 2026-03-12

# F2 Phase Inventory Design

## Goal

Turn the remaining F2-band gaps into a concrete implementation inventory, classify what is actually buildable on the current codebase, and recommend the next sequence after F1 completion.

This document covers:

1. Section `6.7` delivery scope rules across non-limited trigger families
2. Section `7.10` tool orchestration policy
3. Section `9.5` optional S2 inputs / optional block execution context beyond the text-first limited path
4. Section `11` broader failure nodes for non-limited triggers
5. Section `13` import / control-plane contract
6. Section `14` public-life contract deepening

## 1. Current F2 Baseline

The repository now has strong enabling substrate:

1. limited-path kernel with planner-first S2 and structural audit
2. runtime-state ownership and invariants
3. structured tool-result context on the limited path
4. stage-debug and trace classification
5. canonical package compilation, activation readiness, and control-plane bootstrap
6. public-life persistence, dispatch, retelling-hook flow, plaza read model, and public-profile summary

This means the F2 question is no longer “can the core architecture support it?” but “which contracts can be deepened now without inventing a new platform?”

## 2. F2 Area Audit

## 2.1 Section 6.7 Delivery Scope Rules Across Non-Limited Trigger Families

Spec requirement:

1. `user_message` and `direct_message` may use the full planner-approved delivery space
2. `proactive_authorized` defaults to lower-pressure delivery unless explicitly escalated
3. internal triggers must not enter user-visible multi-message delivery by default

Current state:

1. implemented limited trigger slice already behaves correctly
2. scheduler/state-only rows (`heartbeat`, `cron`, `fact_sync`) now bypass planner/S2/delivery entirely
3. broader trigger families such as `system_event`, `social_notification`, and `monetization_event` do not yet have explicit delivery governance

What is missing:

1. delivery-scope policy for the next trigger rows
2. a clear matrix mapping from trigger family to allowed delivery modes / user-visible emission scope

Can current infrastructure support it?

1. yes, for the next trigger rows
2. the entry guard, engine routing, and failure policy router already provide the right seams

Assessment:

- Buildable now: `yes`
- Needs new systems: `no`
- Best form: routing/policy deepening, not a delivery-platform rewrite

## 2.2 Section 7.10 Tool Orchestration Policy

Spec requirement:

1. planner may request tool use
2. tool execution belongs to a separate orchestration layer
3. tool results return as structured internal context

Current state:

1. planner emits `tool_orchestration_blueprint`
2. domain policy already carries `allow_tool_orchestration`
3. failure router already models tool-orchestration and tool-execution failures
4. structured tool-result context now exists
5. there is no real tool broker/executor

What is missing:

1. broker contract
2. policy/runtime legality beyond shape-only planning
3. success/absent/failure lifecycle for tool-result context

Can current infrastructure support it?

1. partially
2. policy + broker contract + audit are feasible now
3. real execution is not feasible without a new system

Assessment:

- Buildable now: `partial`
- Needs new systems: `for real execution, yes`
- Best F2 slice: broker contract and policy readiness only

## 2.3 Section 9.5 Optional S2 Inputs Beyond The Text-First Slice

Spec requirement:

1. S2 should receive richer structured internal context for optional execution blocks
2. tool/media/outing contexts should not be collapsed into plain text summaries

Current state:

1. limited text-first S2 input is strong
2. structured tool-result context is now real
3. tool/media/outing blocks are surfaced in prompt assembly
4. non-text execution contexts are still not equally mature runtime contracts

What is missing:

1. generalized optional execution context bundle
2. compact internal summaries for non-text execution state
3. a shared contract between planner/optional execution/S2 beyond current per-block prompt stitching

Can current infrastructure support it?

1. partially
2. richer context bundling is feasible now
3. actual non-text execution still wants new systems

Assessment:

- Buildable now: `partial`
- Needs new systems: `for execution-complete support, yes`
- Best F2 slice: unified optional execution context contract

## 2.4 Section 11 Broader Failure Nodes For Non-Limited Triggers

Spec requirement:

1. broader trigger families should route through explicit failure-node behavior
2. tool/internal paths should not remain under-modeled compared with the limited slice

Current state:

1. failure router vocabulary is already broad
2. origin-stage audit exists
3. implemented limited rows exercise user/direct/proactive/internal scheduler nodes well
4. broader non-limited trigger families still do not originate all their relevant nodes in runtime

What is missing:

1. runtime origin points for more trigger classes
2. delivery/precheck/planner/S2 governance for those next families
3. consistent audit expectations beyond the limited slice

Can current infrastructure support it?

1. yes, for the governance part
2. no, for nodes that depend on a real tool executor

Assessment:

- Buildable now: `yes` for routing/governance
- Needs new systems: `only for true tool-execution-derived failures`

## 2.5 Section 13 Import / Control-Plane Contract

Spec requirement:

1. stronger import artifact contract
2. clearer compile / validation / activation surfaces
3. better convergence between runtime bootstrap and public-profile bootstrap

Current state:

1. canonical package compilation exists
2. activation readiness exists
3. control-plane types and bootstrap source exist
4. runtime/public-profile control-plane debug exists
5. import/create/export card routes exist
6. review/publish/commissioning workflow is still incomplete

What is missing:

1. first-class compile artifacts
2. clearer validation/commissioning metadata
3. route/API exposure of those artifacts
4. stronger control-plane convergence across the existing bootstrap paths

Can current infrastructure support it?

1. strongly yes
2. the compile, activation, control-plane, and debug primitives already exist

Assessment:

- Buildable now: `strongly yes`
- Needs new systems: `only for durable publish/review lifecycle completion`

## 2.6 Section 14 Public-Life Contract Deepening

Spec requirement:

1. stronger dispatch contract
2. broader outcome ladder
3. narrative significance scoring
4. richer observability and public projection contract

Current state:

1. `OutingOffer`, `DispatchInstance`, `PlazaPlacement`, and `RetellingHook` persistence already exist
2. dispatch runner exists
3. public-life bridge exists
4. plaza read model exists
5. public-profile presence summary exists
6. soft retelling is now stronger on the limited path
7. significance, outcome-ladder formalization, and broader public observability are still partial

What is missing:

1. explicit outcome ladder module
2. narrative significance scorer
3. richer public-life trace surface
4. public-profile read-model enrichment from those new signals

Can current infrastructure support it?

1. strongly yes
2. the storage, runner, and read-model substrate is already there

Assessment:

- Buildable now: `strongly yes`
- Needs new systems: `only for later privacy/topology/salience/publish dependency completion`

## 3. Classification: Buildable Now vs Needs New Systems

## 3.1 Substantially Buildable On Current Infrastructure

1. Section `14` public-life contract deepening
2. Section `13` import/control-plane hardening
3. Section `6.7` delivery-scope governance for next trigger rows
4. Section `11` broader non-limited trigger failure governance

## 3.2 Partially Buildable Now, But Executor/Platform-Bound Beyond Contract Shaping

1. Section `7.10` tool orchestration policy
2. Section `9.5` optional S2 inputs beyond the text-first slice

These can proceed in F2 only up to:

1. policy/broker contract
2. structured internal context
3. readiness and audit semantics

They should stop before pretending real tool/media execution exists.

## 3.3 Still System-Bound If Fully Completed

1. actual tool broker/executor
2. generalized optional execution backend
3. durable publish/review workflow
4. full public-life privacy/safety/topology/salience platform

## 4. Recommended F2 Priority Ordering

## P1: Section 14 Public-Life Contract Deepening

Why first:

1. best current substrate
2. directly deepens an already-live limited-path/public-profile loop
3. produces meaningful behavioral depth without needing a new platform

Target slice:

1. outcome ladder formalization
2. narrative significance scoring
3. public-life observability deepening
4. public-profile read-model enrichment

## P2: Section 13 Import / Control-Plane Hardening

Why second:

1. strongest internal-system substrate after Section 14
2. high leverage across all runtime paths
3. mostly contract/workflow hardening on top of existing compile and bootstrap code

Target slice:

1. compile report / validation artifact shaping
2. stronger activation / commissioning metadata
3. control-plane convergence and route/debug surfacing

## P3: Section 6.7 + Section 11 Governance For Additional Trigger Families

Why third:

1. depends on selecting which additional trigger rows to activate next
2. mostly policy/routing once the higher-leverage public/control-plane work is in place

Target slice:

1. delivery-scope rules for next trigger rows
2. matching failure-node routing and audit

## P4: Section 7.10 + Section 9 Optional Execution Context

Why fourth:

1. can deepen broker/context contract now
2. but execution-complete behavior still wants new systems

Target slice:

1. broker interface contract
2. unified optional execution context bundle
3. policy and failure readiness

## 5. Detailed Design For Top-Priority F2 Items

## 5.1 P1 Detailed Design: Section 14 Public-Life Contract Deepening

### Goal

Deepen the current public-life system on the existing persistence/read-model base, not by creating a new public platform.

### A. Outcome Ladder Formalization

Add a dedicated module:

`src/public-life/outcome-ladder.ts`

Responsibilities:

1. accept dispatch evidence
2. return a deterministic `outcome_level`
3. return a compact audit summary explaining why that outcome level was chosen

Inputs:

1. dispatch type
2. placement count
3. selected hub
4. significance score
5. encounter flags or simple evidence summary

Outputs:

1. `outcome_level`
2. `primary_outcome_eligible`
3. compact reasoning/audit fields

This should replace ad hoc direct assignment in `dispatch-runner.ts`.

### B. Narrative Significance Scoring

Add:

`src/public-life/significance.ts`

Responsibilities:

1. compute deterministic significance score for a dispatch outcome
2. prioritize narrative fit over popularity metrics

Phase-2 scoring inputs:

1. dispatch intent
2. outcome summary
3. placement evidence
4. source/human salience hints
5. persona modulation inputs

Outputs:

1. `significance`
2. factor-level breakdown for audit/debug

No embeddings or learned rankers are needed for this F2 slice.

### C. Dispatch Observability Deepening

Extend public-life observability through existing trace/audit patch points:

1. outing offer summary
2. dispatch instance summary
3. significance score breakdown
4. outcome ladder decision
5. retelling-hook summary

This can live in:

1. kernel trace patching
2. public-life bridge result
3. PG observability payloads

No new trace backend is required.

### D. Public-Profile Read-Model Enrichment

Enrich the public-profile summary/projection with:

1. latest dispatch intent summary
2. latest significance score
3. richer outcome ladder presentation
4. latest plaza/outcome metadata derived from the already-persisted public-life records

Keep it projection-only and bounded.

### Main Files To Change

1. [dispatch-runner.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/public-life/dispatch-runner.ts)
2. new [outcome-ladder.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/public-life/outcome-ladder.ts)
3. new [significance.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/public-life/significance.ts)
4. [behavior-public-life-bridge.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-public-life-bridge.ts)
5. [latest-public-life.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/public-profile/latest-public-life.ts)
6. [presence-summary.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/public-profile/presence-summary.ts)
7. engine/PG trace patch points

### Tests To Add

1. outcome ladder unit tests
2. significance scoring unit tests
3. dispatch-runner integration tests asserting ladder/significance/retelling outputs
4. public-profile presence summary tests for enriched fields
5. engine/API-level observability assertions

## 5.2 P2 Detailed Design: Section 13 Import / Control-Plane Hardening

### Goal

Promote the current canonical package + activation + control-plane substrate into a more explicit import/control-plane contract without attempting a full publish/review platform yet.

### A. Compile / Validation Artifact Surface

Add first-class import artifacts:

1. `compile_report`
2. `validation_profile`
3. `recommended_calibration_patches`
4. `import_recipe_version`

These can initially be generated JSON artifacts under the workspace/control-plane layer.

### B. Control-Plane Convergence

Ensure:

1. runtime bootstrap
2. public-profile bootstrap
3. compile/control-plane inspection

all consume the same explicit control-plane aggregation semantics.

### C. Activation / Commissioning Metadata

Without building a full workflow, add:

1. clearer distinction between `compiled_draft`, `activation_ready`, and `public_ready`
2. bounded validation/commissioning summary fields
3. explicit blockers and warnings in the compile/control-plane artifact

### D. Route / Debug Surfacing

Add clean route/debug accessors for the new control-plane artifacts by extending the existing debug surfaces rather than inventing a separate API family.

### Main Files To Change

1. [compiler.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/character-compilation/compiler.ts)
2. [activation.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/character-compilation/activation.ts)
3. [types.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/control-plane/types.ts)
4. [bootstrap.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/control-plane/bootstrap.ts)
5. [cards.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/cards.ts)
6. [debug.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/debug.ts)
7. [api-v1.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/api-v1.ts)

### Tests To Add

1. compile/control-plane artifact unit tests
2. runtime/public-profile/control-plane parity tests
3. card/import route tests for new artifact surfaces
4. debug/API route tests for control-plane artifact retrieval

## 5.3 P3 Detailed Design: Delivery Scope + Failure Governance For Additional Trigger Rows

### Goal

Extend the strong limited delivery/failure governance to the next trigger families without broad runtime rewrites.

### What To Build

1. choose the next explicit trigger family set:
   - `system_event`
   - `social_notification`
   - `monetization_event`
2. define each row’s allowed delivery scope:
   - no delivery
   - single-message only
   - planner/S2 eligible with explicit guard
3. map each row to explicit failure-node defaults

### Why Third

Because it depends on which next trigger rows are activated, while P1/P2 already sit on stronger existing substrate.

## 5.4 P4 Detailed Design: Tool Policy + Optional S2 Input Context

### Goal

Prepare the repo for a later tool/media executor without pretending it already exists.

### What To Build

1. tool broker interface contract
2. unified optional execution context bundle for S2
3. policy and failure readiness around absent/failed/success tool result states

### Why Fourth

Because it becomes infrastructure-bound as soon as it moves beyond contract shaping.

## 6. Recommendation

Start F2 with **Section 14 public-life contract deepening**.

Why:

1. it has the best current infrastructure fit
2. it deepens already-live public/retelling behavior
3. it creates meaningful feature depth without waiting on new systems

Second priority should be **Section 13 control-plane/import hardening** for the same reason on the internal/system side.

# Alan Engine Capability Status

_Last updated: 2026-03-12 (public eligibility gating checkpoint)_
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

### Current implementation checkpoints driving the engine
- `docs/plans/2026-03-09-behavior-kernel-entry-guard-design.md`
- `docs/plans/2026-03-09-behavior-kernel-limited-entry-design.md`
- `docs/plans/2026-03-09-behavior-kernel-limited-validator-design.md`
- `docs/plans/2026-03-10-alan-engine-capability-status-design.md`
- `docs/plans/2026-03-11-emotional-bid-design.md`
- `docs/plans/2026-03-11-reassurance-request-design.md`
- `docs/plans/2026-03-11-open-question.md`
- `docs/plans/2026-03-11-closure-design.md`
- `docs/plans/2026-03-11-task-confirmation-design.md`
- `docs/plans/2026-03-11-repair-bid-design.md`
- `docs/plans/2026-03-11-protest-bid-design.md`
- `docs/plans/2026-03-11-proactive-authorized-path-design.md`
- `docs/plans/2026-03-12-f2-phase-inventory-design.md`
- `docs/plans/2026-03-12-f3-phase-design.md`
- `docs/plans/2026-03-12-domain-policy-hardening-design.md`

### Conflict rule
If old product code, older frontend assumptions, or legacy Alan behavior conflicts with the new engine spec, the **new engine spec wins**.

## Capability Status

### Stable
- **F1 Behavior-Kernel Core**
  - Explicit behavior-kernel entry guard exists and is auditable.
  - Limited-path private-chat execution is real for `user_message`, `direct_message`, and `proactive_authorized`.
  - Planner-first limited S2 execution is active for all 11 current V1 acts.
  - Semantic risk enforcement, content-frame enforcement, fail-closed fallback, and audit propagation are all in the live path.
- **F2 Public-Life Deepening**
  - Public-life bridge and persistence are stable.
  - Outcome ladder formalization is implemented and tested.
  - Narrative significance scoring is implemented and tested.
  - Public retelling-hook routing and source/pressure-aware retelling are stable on the limited path.
- **F2 Control-Plane Hardening**
  - Shared bootstrap flow is used by runtime, public-profile, and debug paths.
  - Control-plane compile/debug summary surfaces are stable enough for integration.
  - Activation/commissioning readiness fields are present in the control-plane debug path.
  - Public-profile remains a projection/read-model, not a second truth source.
- **F2 Trigger Governance**
  - `system_event` governance is implemented with subtype-aware routing.
  - `social_notification` governance is implemented with internal/visible constrained delivery behavior.
  - `monetization_event` governance is implemented with internal-only and low-pressure acknowledgment branches.
  - Failure-policy routing covers these broader trigger families explicitly.
- **F2 Tool Broker Contract**
  - Planner optional blocks for tool/media/outing are stable engine contracts.
  - Structured tool-result context shape is implemented and available to limited S2 prompt assembly.
  - Tool broker failure semantics are routed through canonical failure policy instead of ad-hoc branches.
- **F2 Ownership / Invariant Discipline**
  - Runtime ownership assertions protect the critical limited-path state slice.
  - Delivery commit, proactive Time Sync, reactive ingestion, and event settlement all pass through invariant-safe transitions.
  - Ownership auditing is propagated into `kernel_entry`.
- **F3 Content-Frame Tightening**
  - Content-frame validation is no longer only a loose audit hint; it now deterministically blocks obvious frame drift.
  - Task-confirmation validation includes concrete next-step reference checks.
  - Limited S2 prompt assembly includes stronger content-frame declarations and negative constraints.
- **F3 Replay / Override Debug Surfaces**
  - `POST /debug/s1`, `POST /debug/planner`, and `POST /debug/s2` are stable stage-debug surfaces.
  - `POST /debug/state-override` exists and runs a non-persistent single-turn debug execution with an overridden runtime state.
  - `POST /debug/replay` exists and runs a non-persistent full limited-path replay from a provided state snapshot and trigger event.
  - `POST /debug/replay/:stage` exists for per-stage replay (s1, planner, s2) with trace-based input resolution.
  - Structured override contract: `override_s1_output`, `override_planner_output`, `override_tool_result_context` replace upstream inputs for targeted debugging.
  - `DebugRunKind` classifies runs as `real`, `synthetic`, `debug`, `replay`, `overridden`, or `injected`.
  - Debug capability level gating: level 1 allows replay and stage debug, blocks state override and injection.
  - Debug outputs now include structured optional execution context, retelling context, and cognitive modifier audit.
- **F3 Engine Orchestration Extraction**
  - Post-turn state settlement orchestration has been extracted out of `engine.ts`.
  - Delivery timing / commit coordination / proactive drop coordination have been extracted out of `engine.ts`.
  - `engine.ts` is now primarily a router/dispatcher plus top-level orchestration seam wiring.
- **Observability / Debug Metadata**
  - `kernel_entry` compact audit blocks are populated on success, fallback, drop, and persisted trace / PG observability paths.
  - Full-trace stage envelopes are present on synthetic and real runs.
  - Internal debug surfaces are stable for runtime/public-profile/control-plane analysis.
- **Regression / Verification Harness**
  - Golden regression coverage includes `BR-001` through `BR-023`.
  - Full act-level content-frame matrix coverage exists for all 11 current V1 acts.
  - Phase-2 candidate cases from PRD Section 10.6 are implemented.
  - Mainline test coverage is now `1610+` tests across `191` test files.
- **Domain Policy Hardening**
  - V1 capability profile fields (`romantic_allowed`, `flirting_allowed`, `explicit_adult_allowed`, `roleplay_allowed`, `image_suggestion_allowed`, `voice_intimacy_allowed`) are resolved per domain and audited.
  - Hard boundary pre-enforcement runs before the planner and blocks plans that violate domain-level safety constraints.
  - S2 routing policy is declared per domain (`sfw`, `adult`, `therapeutic`) and available to prompt assembly.
  - Await contract cooldown tracking enforces domain-level repeated high-urgency limits.
  - Creator consent contract is enforced through capability profile and boundary policy.
- **Language Parity**
  - S2 prompt includes language guidance block that infers zh/ja/en from conversation context.
  - Content-frame validation uses broadened CJK patterns and CJK subtoken matching for task references.
  - Chinese template fallback variants cover all 11 V1 act types.
- **Behavioral Depth / Decision Enrichment**
  - Planner decision enrichment includes cadence rhythm deviation, momentum+depth scoring, and threshold override integration.
  - S2 prompt enrichment includes relationship trajectory context, interaction pattern summary, and threshold override visibility.
  - Decision basis enrichment includes cadence rhythm deviation, threshold override summary, turn-goal lifecycle, and cognitive modifier audit.
- **State Invariant Hardening**
  - `assertEmotionStateRanges()` validates valence (-100..100), arousal (0..100), and sparse_tags values (0..100).
  - `interaction_momentum` range (0..100) is validated in `assertInvariants()`.
  - Trace stage envelope population covers t0 through t8 at runtime (previously t0-t3/t5 were missing).
- **Public Eligibility Gating**
  - Commissioning state check at public-life bridge boundary: `validated_active`, `provisional_active`, `public_ready` → allowed; all else → fail-closed block.
  - Max-1-concurrent-offer-per-character-user guard prevents duplicate pending offers.
  - Retelling hooks remain queryable after consumption for replay/debug.
  - Runtime path defaults to `provisional_active` (entry guard already validates character eligibility).

### In Progress
- **Full Private-Chat Kernel Takeover**
  - The limited path is real and stable enough to depend on internally, but the long-term direction is still broader takeover of the whole private-chat runtime rather than permanent coexistence with legacy paths.

### Planned
- **Platform-Bound Tool Execution**
  - Real tool executor
  - Non-text execution backend
- **Platform-Bound Publish / Review Workflow**
  - Durable publish/review workflow platform
  - Broader compile / import / publish / commissioning workflow lifecycle
- **Platform-Bound Safety / Topology Layer**
  - Full privacy / safety / topology / salience platform
  - Broader public eligibility dependencies beyond today’s bounded mainline contract

### Deferred
- **Legacy Frontend Compatibility As A Priority Driver**
  - Old frontend assumptions should not drive engine architecture changes.

## Implemented Now

The following are already on the engine mainline and should **not** be reimplemented in parallel elsewhere without alignment:

### Behavior Kernel Safety / Control
- Explicit `Behavior Kernel Entry Guard`
- Limited entry contracts for `user_message`, `direct_message`, and `proactive_authorized`
- Planner-first limited S2 execution for all 11 current V1 acts
- Semantic risk gate
- Deterministic content-frame gate
- Fail-closed fallback behavior
- Trigger-dependent failure-policy routing
- Compact execution audit fields in `kernel_entry`
- Ownership assertions and invariant-safe protected state transitions
- Domain hard boundary pre-enforcement before planner
- V1 capability profile flags per domain
- Await contract cooldown tracking

### Broader Trigger Governance
- `system_event` subtype routing and internal-only governance
- `social_notification` visibility and constrained delivery governance
- `monetization_event` subtype routing, constrained acknowledgment scope, and drop/audit failure posture

### Public-Life / Control-Plane Deepening
- Public-life bridge and persistence
- Public-profile projection/read model
- Outcome ladder formalization
- Narrative significance scoring
- Control-plane bootstrap convergence
- Compile/debug summary surfaces
- Activation / commissioning readiness debug surfacing

### Planner / Optional Block Contracts
- Explicit ordered rule table: `ACT_TYPE_RULES`
- Single-source rule resolver: `resolveActRule()`
- Builder dispatch map: `ACT_PLAN_BUILDERS`
- Structured tool-result context
- Ownership generalization over the critical limited-path state slice
- `cognitive_modifier_proposals`
- Retelling context summary
- Turn-conditioned `outing_offer_blueprint` gating
- Retelling-hook consumption invariants

### Rich Internal Debugging
- Stage-debug routes for S1 / planner / S2
- Per-stage replay: `POST /debug/replay/:stage` (s1, planner, s2)
- `POST /debug/state-override`
- `POST /debug/replay`
- Structured override contract: `override_s1_output`, `override_planner_output`, `override_tool_result_context`
- `DebugRunKind` classification: real, synthetic, debug, replay, overridden, injected
- Debug capability level gating (level 0-1)
- Full trace stage envelopes
- Structured optional execution context in debug output
- Structured retelling context in debug output
- Structured cognitive modifier audit in debug output

### Domain Policy Enforcement
- V1 capability profile flags resolved per domain profile
- Hard boundary pre-enforcement before planner
- S2 routing policy declared per domain
- Await contract cooldown tracking
- Creator consent enforcement through capability and boundary policy

### Language Parity
- S2 prompt language guidance (zh/ja/en inference)
- CJK-aware content-frame validation with subtoken matching
- Chinese template fallback variants for all 11 V1 acts

### Behavioral Depth
- Planner cadence rhythm deviation, momentum+depth scoring, threshold override integration
- S2 relationship trajectory context, interaction pattern summary, threshold override visibility
- Decision basis cadence/threshold/turn-goal/cognitive-modifier enrichment

### Regression Helpers / Test Infrastructure
- Golden regression coverage: `BR-001` through `BR-023`
- Phase-2 candidate cases from PRD Section 10.6
- Content-frame matrix helpers with cross-act collision coverage
- Domain-policy-driven golden cases
- Expanded limited-path runtime / PG adapter / API-v1 regression coverage

## Planned / TODO

### Remaining Mainline Ownership
- Real tool executor and broker-to-executor platform
- Durable publish/review workflow
- Broader commissioning / validation / import control-plane lifecycle
- Full privacy / safety / topology / salience platform
- Wider non-text / artifact execution backend support

### Not Planned As Separate Parallel Work
- A second planner routing layer
- A second fallback enforcement stack
- A second replay / override debug stack
- Any alternate engine mainline that diverges from the canonical behavior spec

## Integration Guidance

### Safe To Depend On Now
- `kernel_entry` metadata on internal API-v1 surfaces
- Limited-path stance / act / rule / content-frame / decision-basis metadata for internal integration
- Public-life persistence and public-profile projection behavior
- Outcome ladder and significance behavior in the public-life layer
- Structured tool-result context contract for limited S2 prompt assembly
- Ownership / invariant behavior on the critical limited-path state slice
- Stage-debug routes, per-stage replay, structured override contract, and debug capability level gating for internal debugging
- Domain policy capability flags and hard boundary pre-enforcement
- S2 routing policy declarations
- Await contract cooldown enforcement
- Language-aware S2 prompt guidance and content-frame validation
- Extracted orchestration seams:
  - `src/server/behavior-kernel-delivery-orchestration.ts`
  - `src/server/behavior-kernel-state-settlement.ts`

### Use Carefully / Internal Contract
- Exact rule ids and summaries
- Internal audit/debug metadata that is not explicitly part of external product APIs
- Stage-envelope field shape for synthetic debug runs
- Optional execution context detail that exists for debug and explainability rather than external product contract

### Do Not Treat As Stable Public API Yet
- Internal fallback-enforcement details
- Exact prompt assembly wording
- Internal trace-envelope structures outside explicit debug surfaces
- Platform-bound items still listed in Planned / TODO

### Practical Integration Rule
- Reuse the engine surfaces that already exist.
- Do not build parallel planner / fallback / replay / trigger-governance stacks.
- If a capability here is marked Stable or Implemented Now, treat it as owned by the engine mainline.

## Collaboration Rules

- If a capability is marked **In Progress** or **Planned**, do **not** build a separate parallel implementation without alignment.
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

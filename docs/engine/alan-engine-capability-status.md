# Alan Engine Capability Status

_Last updated: 2026-03-12_  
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
- `docs/plans/2026-03-11-emotional-bid-design.md`
- `docs/plans/2026-03-11-reassurance-request-design.md`
- `docs/plans/2026-03-11-open-question.md`
- `docs/plans/2026-03-11-closure-design.md`
- `docs/plans/2026-03-11-task-confirmation-design.md`
- `docs/plans/2026-03-11-repair-bid-design.md`
- `docs/plans/2026-03-11-protest-bid-design.md`
- `docs/plans/2026-03-11-proactive-authorized-path-design.md`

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
- **Limited Domain Policy Authority**
  - A limited-path domain-policy resolver now exists.
  - Entry guard admission, planner normalization, and proactive consent/boundary checks now consume resolved domain policy rather than only raw `domain_profile` plumbing.
- **Deterministic Regression Harness**
  - Golden regression coverage now includes `BR-001` through `BR-010`.
  - A content-frame matrix now covers pass/fail validation behavior across all 11 current V1 acts.
- **Limited S2 Execution Integration**
  - Limited-mode live S2 execution is active for all 11 V1 acts.
  - The phased allowlist rollout is complete on the limited `user_message` path.
  - Planner-first prompt constraints, structural validation, semantic content-frame validation, and template fallback remain in place together.
- **Limited Enforcement Safety Net**
  - Semantic risk gate
  - Content-frame mismatch gate for obvious expression-type drift
  - Fail-closed fallback
  - Trace/audit visibility
  - Engine/trace propagation for both `SEMANTIC_RISK_BLOCKED` and `CONTENT_FRAME_MISMATCH`
- **Field Ownership / Runtime Invariants**
  - Limited-path protected field ownership is now enforced with runtime assertions.
  - Cross-boundary mutations for protected temporal, await, and relationship fields now fail fast.
  - Delivery commit, proactive Time Sync, reactive ingestion, and event settlement now all run through ownership/invariant checks.
- **Planner Optional Blocks Hardening**
  - `outing_offer_blueprint` remains execution-compatible with the existing public-life flow and is now gated by turn-conditioned low-boundary semantics instead of only a static domain/goal gate.
  - `retelling_hook_consumed` is now invariant-safe: it only becomes true when a real unconsumed hook exists and the selected act actually uses it.
  - `cognitive_modifier_proposals` now exists as planner-output shape on all current V1 acts and defaults to `[]` pending any future materializer.
  - Existing `turn_goals` influence on planner optional blocks is now explicitly covered by tests.
- **Failure-Policy Hardening**
  - `resolveFailurePolicy()` is now the canonical limited-path router for trigger-dependent fallback/drop/error semantics.
  - Proactive planner/S2/delivery failures now resolve to explicit `DROP_AND_AUDIT` behavior with audit reasons.
  - Reactive S2 failure handling now distinguishes transport failure from constraint failure and exposes safe-template fallback permission explicitly.
  - Degraded-but-usable S1 continuation now has an explicit policy branch rather than only implicit runtime behavior.
- **Observability Audit Completeness**
  - `kernel_entry` now carries compact execution-summary audit blocks for:
    - trigger class
    - compact S1 audit
    - failure-policy decision
    - delivery outcome
    - ownership assertion status
  - These audit blocks are now populated on success, fallback, proactive drop, and persisted trace / PG observability paths.
- **S2 Dynamic Input Completeness**
  - Limited S2 prompt assembly now includes explicit identity/domain context, interpretation context, highlighted planner sub-blocks, domain constraint summary, target content frame, and optional-block status.
  - All 11 current V1 acts now receive explicit content-frame input reinforcement in prompt assembly rather than relying only on raw planner JSON plus post-generation validation.

### In Progress
- **Limited Private-Chat Path**
  - `user_message` can enter the new behavior kernel in limited mode.
  - `direct_message` can now also enter the new behavior kernel in limited mode.
  - `proactive_authorized` can now also enter the new behavior kernel in limited mode.
  - Behavior state, planner act resolution, planner-first limited S2 execution, semantic risk gate, and fallback enforcement are active.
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
    - momentum rebounds (`interaction_momentum` rising with safety recovery)
  - this repair-window signal is also exposed on internal audit surfaces for partner debugging
  - This now supports both protection and recovery:
    - repeated strain can push the kernel toward `withdrawal_marker`
    - visible repair / recovery deltas can pull it back toward `repair_acknowledgement` and then softer contact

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
- **Legacy Frontend Compatibility As A Priority Driver**
  - Old frontend assumptions should not drive engine architecture changes.

## Implemented Now

The following are already on the engine mainline and should **not** be reimplemented in parallel elsewhere without alignment:

### Behavior Kernel Safety / Control
- Explicit `Behavior Kernel Entry Guard`
- Limited entry contract for `user_message`
- Limited entry contract for `direct_message`
- Limited entry contract for `proactive_authorized`
- Planner-first limited S2 execution for all V1 limited acts
- Semantic risk gate for passthrough replies
- Fail-closed fallback behavior
- Limited-path audit fields in `kernel_entry`
- Runtime ownership assertions for protected limited-path state transitions
- Trigger-dependent failure-policy routing for reactive fallback and proactive drop/audit semantics
- Complete compact `kernel_entry` execution audit blocks for limited-path success, fallback, and drop paths

### Planner Decision Infrastructure
- Explicit ordered rule table: `ACT_TYPE_RULES`
- Single-source rule resolver: `resolveActRule()`
- Builder dispatch map: `ACT_PLAN_BUILDERS`
- Builder coverage test contract
- Planner optional-block shape for `cognitive_modifier_proposals`
- Turn-conditioned `outing_offer_blueprint` gating
- Retelling-hook consumption invariants on planner output

### Implemented Limited-Path Behavior Differentiation
Current limited path can already distinguish and audit:
- `low_pressure_checkin`
- `emotional_bid`
- `protest_bid`
- `repair_bid`
- `task_confirmation`
- `reassurance_request`
- `closure`
- `repair_acknowledgement`
- `withdrawal_marker`
- `open_question`
- `retelling_update` routing on the planner side
- relationship-driven withdrawal and recovery transitions based on accumulated rupture
- real pending-retelling-hook routing on the limited path (not only planner-level theoretical support)
- retelling lifecycle discipline on the limited path: pending -> routed -> content-framed -> consumed
- retelling expression can now differ in a small deterministic way based on source/pressure (for example understated ambient return vs brighter primary return)
- relationship-presence differentiation that now distinguishes:
  - ordinary low-pressure contact
  - restrained emotional presence (`emotional_bid`)
  - bounded relational protest (`protest_bid`)
  - active repair-reaching (`repair_bid`)
  - concrete next-step acceptance (`task_confirmation`)
  - grounded follow-up curiosity (`open_question`)
  - light reassurance-seeking (`reassurance_request`)
  - calm settling / non-reopening closure (`closure`)
- narrower soft-act boundaries so the limited path can now distinguish:
  - bounded protest vs active repair-reaching
  - bounded protest vs withdrawal
  - concrete next-step acceptance vs grounded follow-up curiosity
  - ordinary soft contact vs grounded follow-up curiosity
  - emotional presence vs reassurance-seeking
  - reassurance-seeking vs visible repair
  - calm closure vs ordinary low-pressure contact
- all V1 spec-listed limited-path acts are now covered on the engine mainline
- all V1 spec-listed limited-path acts now also have live limited-mode S2 generation, with template fallback retained as the safety net when S2 fails or drifts
- `direct_message` now shares the same limited-path act resolution and reactive failure posture as `user_message`
- limited `proactive_authorized` is now implemented as a stricter limited-only path:
  - valid proactive acts are currently `low_pressure_checkin` and `retelling_update`
  - proactive runs through planner-first limited S2 execution
  - proactive failures drop and audit instead of using user-visible safe-template fallback
  - proactive send-side state is only committed after successful delivery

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
- limited direct-message entry
- limited proactive-authorized entry
- rule-driven act selection
- limited live S2 execution for all 11 V1 acts
- semantic risk gate
- content-frame mismatch gate for obvious expression-type drift
- fallback templates and candidate filtering
- stance / act / rule audit fields
- limited content-frame audit
- limited decision-basis audit
- broader limited act coverage now including:
  - `emotional_bid`
  - `protest_bid`
  - `repair_bid`
  - `task_confirmation`
  - `open_question`
  - `reassurance_request`
  - `closure`
- recovery-path contracts for `high_rupture_withdrawal`
- pending retelling-hook visibility in limited decision basis
- retelling source/pressure visibility in limited decision basis
- retelling source/pressure can now influence limited-path retelling tone in a controlled way; brighter retelling now also waits for enough familiarity, safety, and attachment depth
- pending retelling hooks now outrank withdrawal pressure on the limited path so public-life returns are not silently swallowed
- repair and low-pressure contact can now soften slightly when long-term trust/familiarity/safety are already established; repair softness also waits for enough attachment depth and enough current-turn significance, while low-pressure warmth additionally waits for initiative habit to form, recent momentum to stay alive, and now settles into a more natural single-delivery cadence
- these gating conditions are now visible on internal audit surfaces, so partners can tell whether a warm repair/low-pressure tone or a bright/quiet retelling was permitted or intentionally held back
- limited decision summary now explains repair / withdrawal / retelling / soft-contact choices in plain language for internal debug partners
- limited reason family now gives a stable categorical read of the current limited-path decision (`retelling`, `repair_warm`, `repair_residual_hurt`, `repair_cooldown`, `repair_cooling`, `repair_recovery`, `soft_contact_warm`, `soft_contact_reciprocity_wait`, `soft_contact_cooling`, and related withdrawal families), so internal consumers do not have to parse only free-form summaries alone
- limited stability band now gives a higher-level relationship-state read (`fragile`, `warming`, `settled`) on top of the more specific rule/reason metadata
- limited decision basis now also exposes which warmth buffer kind is active (`repair`, `low_pressure`, `retelling_bright`, `retelling_quiet`)
- limited decision basis now also exposes `buffer_origin`, so internal partners can see which relationship conditions actually support the current warmth/brightness buffer (for example relationship depth + momentum vs ambient retelling lightness)
- limited decision basis now also exposes which cooling guard is active (`repair`, `low_pressure`, `retelling`) when a relationship is deep enough for warmth in principle but recent momentum has cooled and the kernel deliberately keeps the tone more measured
- repair softness now also waits for residual hurt to drop below a guard threshold; if hurt remains high, internal audit surfaces report `residual_hurt_guard` instead of falsely reading the turn as ready to soften
- repair softness now also exposes `repair_cooldown_guard`, so internal partners can see when repair remains open but the relationship has mostly settled enough that the tone no longer leans warmer
- low-pressure warmth now also exposes `reciprocal_response_window`, so internal partners can tell when a warmer low-pressure turn is not only relationship-deep but also landing on a turn where the user actually came back and replied
- low-pressure warmth now also exposes `soft_contact_reciprocity_wait`, so internal partners can distinguish “the relationship is warm” from “the relationship is warm and the user has actually stepped back into the rhythm”
- open-question routing now also exposes its own grounded-curiosity decision signals in limited decision basis, so internal partners can see that curiosity and engagement, not only generic soft-contact fallback, drove the act choice
- these explainability layers are now coherent across `limited_reason_family`, `limited_stability_band`, `warmth_buffer_kind`, `buffer_origin`, and `cooling_guard_kind`, so internal partners can reason about both *what* the kernel chose and *how stable / warm / tentative* that choice currently is
- newer soft-act explainability now also distinguishes:
  - `emotional_bid`
  - `protest_bid`
  - `repair_bid`
  - `task_confirmation`
  - `open_question`
  - `reassurance_request`
  - `closure`
- soft-act routing has now been tightened so:
  - visible reassurance-seeking anxiety can outrank generic emotional presence
  - calm settling no longer steals ambiguous low-pressure contact
  - mild reassurance-seeking with trust no longer over-escalates into repair by default
- limited live S2 rollout is now complete for:
  - `low_pressure_checkin`
  - `emotional_bid`
  - `protest_bid`
  - `repair_bid`
  - `task_confirmation`
  - `open_question`
  - `reassurance_request`
  - `closure`
  - `repair_acknowledgement`
  - `withdrawal_marker`
  - `retelling_update`
- template fallback is intentionally retained after rollout completion as the user-visible safety net for transport failure, degraded provider output, structural violations, semantic risk blocks, and content-frame mismatch
- proactive-authorized intentionally does **not** use user-visible safe-template fallback; it drops and audits on send-stage failure
- deterministic regression coverage has been materially expanded:
  - `BR-005` proactive initiative collapse after repeated non-response
  - `BR-006` high-conflict personality under proactive authorization
  - `BR-007` proactive retelling drop without hook consumption
  - `BR-008` creator-adult proactive blocked without consent
  - `BR-009` therapeutic-domain protest normalization
  - `BR-010` await hard-limit collapse
- content-frame matrix pass/fail coverage for all 11 current V1 acts
- all 11 current V1 acts now also receive explicit content-frame declaration and richer structured behavioral context in limited S2 prompt assembly

**Next expected direction:**
- gradually let more real decision and recovery signals shape planner act selection
- continue moving from pure safety net behavior toward more genuine private-chat control
- expand content-frame use from audit-only into tighter but still deterministic expression control
- keep improving internal explainability so other Alan implementation partners can understand why a relationship turn was treated as repair / withdrawal / recovery / retelling / emotional presence / task confirmation / grounded curiosity / reassurance / closure
- keep improving internal explainability so other Alan implementation partners can understand why a relationship turn was treated as repair / protest / withdrawal / recovery / retelling / emotional presence / task confirmation / grounded curiosity / reassurance / closure
- continue letting long-term relationship state and public-life state shape private-chat decisions without introducing a second generator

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
- tool orchestration basic routing on the new kernel path
- continued extraction of limited orchestration from `engine.ts`
- language parity improvements for non-English candidate variants where needed
- further decision enrichment of newer soft acts before adding more broad coverage where appropriate
- fuller replay/state-injection/override debug surfaces beyond the current compact audit completeness
- broader optional-block execution beyond the current limited-path text-first contract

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
- limited decision summaries for quick human-readable debugging
- relationship recovery / rupture behavior status as described in this document
- completed limited-mode S2 execution coverage for all 11 V1 acts, with template fallback still retained as the safety net
- current limited act coverage and internal audit surfacing for:
  - `low_pressure_checkin`
  - `emotional_bid`
  - `protest_bid`
  - `repair_bid`
  - `task_confirmation`
  - `open_question`
  - `reassurance_request`
  - `closure`
  - `repair_acknowledgement`
  - `withdrawal_marker`
  - `retelling_update`
- all V1 spec-listed planner acts are now implemented on the limited private-chat path

### Use Carefully / Experimental
- limited private-chat path behavior fields
- planner decision rule metadata (`limited_rule_id`, `limited_rule_summary`)
- limited content-frame / decision-basis metadata
- retelling source/pressure metadata on internal audit surfaces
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

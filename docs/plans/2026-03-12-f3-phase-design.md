Date: 2026-03-12

# F3 Phase Design: Post-F2 Advancement

## Goal

Advance the remaining PRD-aligned work that does NOT require new infrastructure platforms. F1 closed the limited-path core. F2 deepened contracts across public-life, control-plane, trigger governance, and tool broker shape. F3 now focuses on:

1. monetization_event trigger governance
2. engine orchestration extraction from `engine.ts`
3. fuller replay/override debug surfaces
4. content-frame tightening from audit-only toward deterministic expression control
5. capability status document update

Out of scope for F3:

1. real tool executor
2. durable publish/review workflow platform
3. full privacy/safety/topology/salience platform
4. non-text execution backend
5. language parity (deferred to a separate language-focused phase)

## 1. Monetization Event Trigger Governance

### Current State

1. `monetization_event` exists in trigger type union (`src/types/actions.ts`)
2. entry guard audit type includes `monetization_event` in its trigger_class
3. failure policy has no explicit monetization_event branch
4. no runtime routing for monetization_event in entry guard or engine
5. no delivery scope or S1 adapter for monetization_event

### Design

Follow the same pattern as `system_event` and `social_notification`:

1. add monetization_event subtypes:
   - `subscription_change`
   - `gift_received`
   - `tip_received`
   - `purchase_completed`

2. entry guard governance:
   - `subscription_change` → internal-only, no user-visible delivery
   - `gift_received` → low-pressure single-message eligible with explicit guard
   - `tip_received` → low-pressure single-message eligible with explicit guard
   - `purchase_completed` → internal-only state update

3. failure policy:
   - monetization_event failures → `drop_and_audit` (same as proactive)

4. delivery scope:
   - `gift_received` and `tip_received` may emit single-message acknowledgment
   - no planner/S2 escalation
   - no multi-message delivery

5. engine routing:
   - route through limited-path entry with appropriate guards

### Files To Change

1. `src/behavior/entry-guard.ts`
2. `src/behavior/failure-policy/index.ts`
3. `src/server/engine.ts`
4. `src/storage/pg/clawti-engine.ts`
5. tests for all of the above

## 2. Engine Orchestration Extraction

### Current State

1. `engine.ts` still contains significant orchestration logic that should live in kernel modules
2. limited-path entry has been extracted but the broader engine still mixes routing, state management, and delivery

### Design

Extract these remaining concerns into dedicated modules:

1. **State settlement orchestration**: extract the post-turn state settlement logic from engine.ts into a dedicated `src/server/behavior-kernel-state-settlement.ts`
   - covers: state save timing, settlement ordering, audit
   - does NOT change behavior, only extraction

2. **Delivery orchestration**: extract the delivery coordination logic from engine.ts into `src/server/behavior-kernel-delivery-orchestration.ts`
   - covers: delivery timing, commit coordination, proactive drop logic
   - does NOT change behavior, only extraction

3. **Engine routing cleanup**: after extraction, slim engine.ts to be primarily a router/dispatcher

### Scope Boundary

This is a refactoring-only phase. No behavior changes. The goal is cleaner module boundaries. Tests must remain green before and after.

### Files To Change

1. `src/server/engine.ts` (reduce)
2. new `src/server/behavior-kernel-state-settlement.ts`
3. new `src/server/behavior-kernel-delivery-orchestration.ts`
4. existing tests should continue passing

## 3. Fuller Replay/Override Debug Surfaces

### Current State

1. stage debug APIs exist (`POST /debug/s1`, `/debug/planner`, `/debug/s2`)
2. compact audit blocks exist in kernel_entry
3. no state-injection/override capability for debugging
4. no replay capability for reproducing specific turns

### Design

Add bounded debug surfaces without building a full replay platform:

1. **State override debug endpoint**: `POST /debug/state-override`
   - accepts a partial runtime state override
   - runs a single turn with the override applied
   - returns the full audit output
   - does NOT persist the override
   - gated by debug_capability_level

2. **Turn replay debug endpoint**: `POST /debug/replay`
   - accepts: workspace_id, state snapshot, trigger event
   - runs the full limited-path pipeline with those inputs
   - returns: full audit output including S1, planner, S2, delivery
   - does NOT persist anything
   - gated by debug_capability_level

3. **Richer debug trace output**:
   - extend existing debug routes to return structured optional execution context
   - extend to return structured retelling context
   - extend to return structured cognitive modifier audit

### Files To Change

1. `src/server/routes/debug.ts`
2. `src/server/debug-stage-runner.ts`
3. `src/types/debug.ts`
4. tests

## 4. Content-Frame Tightening

### Current State

1. content-frame validation exists as audit-only gate
2. content-frame mismatch blocks obvious drift but allows edge-case ambiguity
3. S2 prompt includes content-frame declaration but enforcement is still loose

### Design

Tighten content-frame from audit toward deterministic expression control:

1. **Stricter content-frame matching rules**:
   - for high-confidence acts (low_pressure_checkin, closure), tighten frame matching to reject more ambiguous outputs
   - for lower-confidence acts (emotional_bid, repair_bid), keep current tolerance

2. **Content-frame constraint reinforcement in S2 prompt**:
   - add explicit "you MUST produce output matching this content frame" instruction
   - add explicit "do NOT produce content matching these alternative frames" negative constraint
   - keep this as prompt engineering, not post-hoc filtering

3. **Content-frame validation enrichment**:
   - add sub-frame validation for acts that have clear structural expectations
   - e.g., task_confirmation should reference the specific task/next-step

### Files To Change

1. `src/behavior/s2-execution/prompt.ts`
2. `src/server/behavior-kernel-limited-s2-execution.ts` (validation)
3. content-frame validation logic
4. tests

## 5. Capability Status Document Update

### Design

After F3 implementation, update `docs/engine/alan-engine-capability-status.md` to reflect:

1. F2 completed items moved from "In Progress" to "Stable"
2. F3 items documented
3. Updated "Planned / TODO" section
4. Updated integration guidance

## 6. Priority Ordering

1. **monetization_event governance** — smallest isolated change, follows established pattern
2. **content-frame tightening** — high behavioral impact, uses existing seams
3. **replay/override debug surfaces** — high debug value, bounded scope
4. **engine orchestration extraction** — pure refactoring, should come after functional work
5. **capability status update** — documentation, last

## 7. Test Expectations

Starting baseline: 1532 passed, 1 skipped.

Expected additions:
1. monetization_event: ~15-20 new tests
2. content-frame tightening: ~10-15 new tests
3. replay/debug: ~10-15 new tests
4. engine extraction: 0 new tests (existing tests must stay green)

Target: ~1575+ passing tests.

Date: 2026-03-12

# Remaining PRD Gap Inventory

## Goal

Inventory the parts of `docs/debug/specs/alan-behavior-engine-dev-spec.md` that are still not fully implemented on the current engine mainline after the limited-path V1 completion work.

This document is intentionally broader than the limited-path V1 closure.

Important framing:

1. the limited-path V1 private-chat kernel slice is now feature-complete,
2. the full spec is still larger than that slice,
3. this inventory covers the remaining gaps against the full spec, organized by spec section.

## Classification Legend

- `SHAPE_ONLY`
  - type/interface/schema exists, but there is little or no runtime behavior behind it
- `PARTIAL`
  - some runtime behavior exists, but the spec contract is incomplete
- `MISSING`
  - not implemented in meaningful form
- `BLOCKED`
  - depends on infrastructure or subsystem that does not exist yet

## Feasibility Bands

- `F1`
  - can be built next using current infrastructure
- `F2`
  - can be built with moderate refactoring/extensions, but no brand-new platform
- `F3`
  - needs new subsystem/platform work first

## Executive Summary

### Limited-path V1 status

The current limited-path V1 kernel is complete enough for:

1. runtime state and ownership discipline,
2. limited trigger handling (`user_message`, `direct_message`, `proactive_authorized`),
3. all 11 current V1 acts,
4. planner-first limited S2,
5. failure-policy semantics for the implemented trigger slice,
6. compact audit/trace completeness.

### Biggest remaining full-spec gaps

The largest remaining gaps are now outside that core limited-path slice:

1. broader trigger-matrix rows and internal-trigger execution
2. deeper domain-policy enforcement across S1/tool/S2 routing
3. generalized tool/media/public-life execution contracts
4. replay/state-injection/override debug APIs
5. full character compilation/import workflow and publish/review control plane
6. full public-life, plaza, privacy, and commissioning contract

## Feasibility Priority

### F1: Best next candidates without new infrastructure

1. Section 7 domain-policy deepening inside the existing resolver/gates
2. Section 10 regression-matrix expansion beyond the current mandatory slice
3. Section 6 broader trigger-matrix rows that can reuse the current limited runtime pattern
4. Section 8 tool/media optional-block hardening at shape/planner/audit level
5. Section 12 richer stage-debug and trace completeness on top of existing trace routes

### F2: Buildable with moderate extensions

1. Section 9 structured tool-result context and richer optional S2 inputs
2. Section 11 broader failure-node orchestration for tool/internal paths
3. Section 13 import/control-plane workflow hardening beyond current bootstrap/activation
4. Section 14 broader public-life contract completion on the existing persistence/read-model base

### F3: Needs new infrastructure first

1. Section 12 replay APIs, state injection, and override contracts
2. Section 7 full S2 route-family separation
3. Section 8/9 generalized tool/media execution systems
4. Section 13 publish/review workflow as a durable product control plane
5. Section 14 full privacy/safety/topology/commissioning dependencies

## Section-By-Section Inventory

## Section 4: Runtime State Schema

### 4.4 `temporal_context.cadence_baseline_hours`

- Status: `SHAPE_ONLY`
- Gap:
  - field exists, but there is no real relationship cadence learner updating it
- Why:
  - bootstrap/state store provide the field, but runtime code does not materially learn/update it
- Feasibility: `F1`

### 4.10 `threshold_overrides`

- Status: `SHAPE_ONLY`
- Gap:
  - shape exists in runtime state, but there is no substantive dynamic threshold manager
- Why:
  - field is stored and threaded, but runtime mutation/usage remains very light
- Feasibility: `F1`

### 4.7 `goal_stack.turn_goals`

- Status: `PARTIAL`
- Gap:
  - `turn_goals` exist and affect some planner behavior, but there is no fuller ephemeral goal-refresh lifecycle
- Feasibility: `F1`

## Section 5: Field Ownership and Update Responsibility

### 5.x ownership outside the limited-path protected slice

- Status: `PARTIAL`
- Gap:
  - ownership assertions now protect the limited-path critical fields and main transitions, but the discipline is not yet generalized across all engine paths and all state areas
- Why:
  - current enforcement focuses on the limited-path protected fields by design
- Feasibility: `F2`

## Section 6: Trigger Policy Matrix

### 6.4 Trigger rows beyond the current limited trigger slice

- Status: `PARTIAL`
- Gap:
  - `user_message`, `direct_message`, and `proactive_authorized` are real
  - broader rows such as `heartbeat_tick`, `cron`, `fact_sync`, and other internal trigger classes remain mostly policy text
- Feasibility: `F1`

### 6.5 trigger semantics beyond current limited execution

- Status: `PARTIAL`
- Gap:
  - the implemented trigger semantics are strong for the active limited slice, but not for the broader trigger matrix
- Feasibility: `F1`

### 6.6 await-contract permissions across the full trigger set

- Status: `PARTIAL`
- Gap:
  - enforced for the current limited slice, but not generalized across all spec-defined trigger classes
- Feasibility: `F1`

### 6.7 delivery scope rules across non-limited trigger families

- Status: `PARTIAL`
- Gap:
  - strong on the current limited path, but not a full matrix-wide delivery governance layer
- Feasibility: `F2`

## Section 7: Domain Policy Layer

### 7.8 S1 domain policy

- Status: `PARTIAL`
- Gap:
  - domain policy exists and influences admission/planning, but there is no strong S1-specific policy shaping beyond existing upstream behavior and adapter assumptions
- Feasibility: `F1`

### 7.9 Goal layer

- Status: `PARTIAL`
- Gap:
  - goals exist in runtime state and some planner behavior, but the fuller domain-goal / character-goal / turn-goal policy contract is incomplete
- Feasibility: `F1`

### 7.10 Tool orchestration policy

- Status: `SHAPE_ONLY`
- Gap:
  - policy language exists, and planner has a `tool_orchestration_blueprint`, but there is no real limited-path tool orchestration flow
- Feasibility: `F2`

### 7.11 Planner whitelisting

- Status: `PARTIAL`
- Gap:
  - current domain policy constrains planner output and proactive act allowlists, but broader act/capability policy is still thin
- Feasibility: `F1`

### 7.12 Await contract hard limits

- Status: `PARTIAL`
- Gap:
  - urgency/kind limits exist, but broader repetition/cooldown semantics are still light
- Feasibility: `F1`

### 7.13 S2 routing policy

- Status: `MISSING`
- Gap:
  - there is no real route-family or domain-specific S2 routing layer; current S2 path is shared
- Feasibility: `F3`

### 7.14 Hard boundary policy

- Status: `PARTIAL`
- Gap:
  - boundary blocking exists in current admission/policy audit, but the spec-level hard-boundary policy surface is still thinner than described
- Feasibility: `F1`

### 7.15 Creator consent contract

- Status: `PARTIAL`
- Gap:
  - explicit consent runtime input exists, but several consent dimensions are still only carried, not deeply enforced:
    - allowed intimacy modes
    - forbidden tones
    - persona fidelity lock
- Feasibility: `F1`

## Section 8: Reply Behavior Planner Contract

### 8.8 `tool_orchestration_blueprint`

- Status: `SHAPE_ONLY`
- Gap:
  - planner emits the block, but no general runtime execution path consumes it on the limited kernel
- Feasibility: `F2`

### 8.9 `media_payload_blueprint`

- Status: `SHAPE_ONLY`
- Gap:
  - shape exists and artifacts bundle plumbing exists, but there is no meaningful limited-path media execution contract
- Feasibility: `F2`

### 8.10 `outing_offer_blueprint`

- Status: `PARTIAL`
- Gap:
  - planner and downstream public-life materialization exist, but this is still not a fully generalized behavior-kernel optional execution contract
- Feasibility: `F1`

### 8.x cognitive modifier proposals

- Status: `SHAPE_ONLY`
- Gap:
  - planner output shape now exists, but there is no approved downstream materializer
- Feasibility: `F1`

### 8.x turn-goal rewrite semantics

- Status: `PARTIAL`
- Gap:
  - planner reads some turn goals but does not own a fuller ephemeral goal update lifecycle
- Feasibility: `F1`

## Section 9: S2 Execution Contract

### 9.5 structured tool-result context

- Status: `PARTIAL`
- Gap:
  - optional tool result context exists, but is still only a plain string and not a richer structured internal context contract
- Feasibility: `F1`

### 9.5 optional block execution context beyond current text-first slice

- Status: `PARTIAL`
- Gap:
  - optional blocks are now better surfaced in prompt assembly, but only text execution is truly active; tool/media/outing are not equally complete execution surfaces
- Feasibility: `F2`

### 9.x full dynamic-input parity for future non-limited/system-rich paths

- Status: `PARTIAL`
- Gap:
  - strong for the current limited path, but not yet the broader full-engine execution surface implied by the full spec
- Feasibility: `F2`

## Section 10: Test and Regression Case Matrix

### 10.5 mandatory and additional case breadth

- Status: `PARTIAL`
- Gap:
  - `BR-001` through `BR-010` and content-frame matrix are strong, but the spec’s broader case inventory is not fully encoded
- Feasibility: `F1`

### 10.7 acceptance philosophy at larger matrix scale

- Status: `PARTIAL`
- Gap:
  - the current suites validate the limited-path contract well, but the broader acceptance philosophy across full future surfaces is not fully encoded
- Feasibility: `F1`

### 10.8 automation guidance

- Status: `PARTIAL`
- Gap:
  - synthetic time advancement, deeper state-direction automation, and fuller multi-layer case tooling remain incomplete
- Feasibility: `F1`

## Section 11: Failure Policy Matrix

### 11.4-11.8 broader node coverage

- Status: `PARTIAL`
- Gap:
  - the current router/orchestration are strong for the limited trigger slice,
  - but tool-orchestration, tool-execution, and broader internal-trigger failure paths are not equally realized in runtime behavior
- Feasibility: `F2`

### 11.9 safe template fallback policy across a broader product envelope

- Status: `PARTIAL`
- Gap:
  - current behavior is correct for reactive limited mode and proactive drop,
  - but the broader product/default policy envelope remains narrower than the full table
- Feasibility: `F1`

## Section 12: Observability & Debugging Contract

### 12.4 step debug APIs

- Status: `PARTIAL`
- Gap:
  - internal debug surfaces exist, but the explicit stage-isolated `/debug/s1`, `/debug/planner`, `/debug/s2` contract is not fully realized as described
- Feasibility: `F2`

### 12.5 replay APIs

- Status: `MISSING`
- Gap:
  - replay from stored trace ids as first-class debug API does not exist
- Feasibility: `F3`

### 12.6 state injection contract

- Status: `MISSING`
- Gap:
  - no `PATCH /debug/state` style runtime state injection capability exists
- Feasibility: `F3`

### 12.7 override contract

- Status: `MISSING`
- Gap:
  - no explicit override surfaces for S1/planner/tool/S2 prompt inputs
- Feasibility: `F3`

### 12.8 debug capability levels

- Status: `PARTIAL`
- Gap:
  - some internal debug surfaces and audit completeness exist, but not the full capability ladder described by the spec
- Feasibility: `F2`

### 12.9 synthetic vs real run classification

- Status: `PARTIAL`
- Gap:
  - some synthetic/debug distinctions exist in docs and practice, but the spec-level classification contract is not yet a uniform runtime surface
- Feasibility: `F2`

### 12.10 determinism envelope

- Status: `PARTIAL`
- Gap:
  - replay-safe compact audit is improved, but no explicit determinism envelope contract is enforced for debug/replay
- Feasibility: `F3`

### 12.11 production safety requirements

- Status: `PARTIAL`
- Gap:
  - broad production safety principles are followed, but replay/injection/override safety rules are not yet implemented because those systems do not exist
- Feasibility: `F3`

## Section 13: Character Compilation and Import Contract

### 13.3 Day 0 minimum viable character kernel

- Status: `PARTIAL`
- Gap:
  - package compilation and activation readiness exist,
  - but the broader spec-level onboarding/creation kernel is larger than current mainline behavior
- Feasibility: `F2`

### 13.4 Natural-language character creation flow

- Status: `PARTIAL`
- Gap:
  - card-import/generator tooling exists, but the full controlled creation flow is not implemented as a cohesive spec-level contract
- Feasibility: `F2`

### 13.5 ST asset compilation matrix

- Status: `PARTIAL`
- Gap:
  - core compilation exists, but not the full matrix and fidelity contract described by the spec
- Feasibility: `F2`

### 13.6 Worldbook and preset compatibility policy

- Status: `PARTIAL`
- Gap:
  - some route/config handling exists, but the full compatibility policy is not deeply implemented
- Feasibility: `F2`

### 13.7 provenance / confidence / review state

- Status: `PARTIAL`
- Gap:
  - pieces of activation/review readiness exist, but not the broader provenance/confidence workflow described in the spec
- Feasibility: `F2`

### 13.8 policy overlay and multi-tenant capability resolution

- Status: `PARTIAL`
- Gap:
  - control-plane/bootstrap policy resolution exists,
  - but the broader import/publish overlay system is incomplete
- Feasibility: `F2`

### 13.9 review workflow and publish gate

- Status: `MISSING`
- Gap:
  - no full review/publish workflow matching the spec exists
- Feasibility: `F3`

### 13.10 defaulting / clarification / safe inference

- Status: `PARTIAL`
- Gap:
  - there are defaulting and activation protections, but not a complete clarifying/control-plane import workflow
- Feasibility: `F2`

### 13.9 Control Plane Hardening / 13.10 Creator-Twin Public Profile Read Model / 13.11 Canonical Package

- Status: `PARTIAL`
- Gap:
  - canonical package, activation, public-profile read model, and control-plane debug exist,
  - but the full broader control-plane contract is incomplete
- Feasibility: `F2`

### 13.12 through 13.15 commissioning / validation / import control plane

- Status: `MISSING`
- Gap:
  - no full commissioning lifecycle, validation profile lifecycle, or import control-plane workflow matching the spec
- Feasibility: `F3`

## Section 14: Public Life, Moments, and Plaza Contract

### 14.3 public life model

- Status: `PARTIAL`
- Gap:
  - persistence and object model exist, but the full spec-level behavioral/public contract is larger
- Feasibility: `F2`

### 14.4 narrative dispatch contract

- Status: `PARTIAL`
- Gap:
  - dispatch instance flow exists, but not the full narrative dispatch contract across broader public systems
- Feasibility: `F2`

### 14.5 dispatch types and one-time instance model

- Status: `PARTIAL`
- Gap:
  - public dispatch is real; the broader dispatch taxonomy remains limited
- Feasibility: `F2`

### 14.6 plaza topology

- Status: `PARTIAL`
- Gap:
  - plaza placement/read model exists, but not the richer topology system implied by the spec
- Feasibility: `F3`

### 14.7 1-to-N placement with single primary outcome

- Status: `PARTIAL`
- Gap:
  - current dispatch runner has limited placement and outcome handling, but the broader contract is not fully generalized
- Feasibility: `F2`

### 14.8 outcome ladder

- Status: `PARTIAL`
- Gap:
  - current outcome levels exist in practice, but not the full ladder and contract breadth implied by the spec
- Feasibility: `F2`

### 14.9 narrative significance scoring

- Status: `PARTIAL`
- Gap:
  - there is some significance logic indirectly in current systems, but not a clear full public-life significance scoring layer
- Feasibility: `F2`

### 14.10 human salience and reciprocity policy

- Status: `MISSING`
- Gap:
  - no full public-life salience/reciprocity policy system exists
- Feasibility: `F3`

### 14.11 soft retelling

- Status: `PARTIAL`
- Gap:
  - retelling hook lifecycle and limited-path retelling behavior are real,
  - but the broader soft-retelling public contract is still partial
- Feasibility: `F1`

### 14.12 public safety and privacy

- Status: `MISSING`
- Gap:
  - no full public-life privacy/safety policy layer matching the spec exists
- Feasibility: `F3`

### 14.13 public eligibility and commissioning dependency

- Status: `MISSING`
- Gap:
  - no full dependency gate from commissioning/activation into public eligibility exists at the broader spec level
- Feasibility: `F3`

### 14.14 observability requirements

- Status: `PARTIAL`
- Gap:
  - public-life persistence/read models and some debug surfaces exist,
  - but the full spec-level public-life observability contract remains incomplete
- Feasibility: `F2`

## Sections With No Material Remaining Gap For The Current Limited-Path Core

These sections are not “full spec complete,” but they no longer have major remaining gaps for the current limited-path core slice:

1. Section 4 runtime state schema
2. core Section 5 limited-path ownership discipline
3. core Section 8 planner contract for the 11 implemented V1 acts
4. core Section 9 limited-path planner-first S2 execution
5. core Section 11 limited trigger-slice failure semantics
6. core Section 12 compact audit/trace visibility for limited-path execution

## Bottom Line

The limited-path V1 kernel is closed.

The remaining PRD gap inventory is now dominated by:

1. full-spec breadth beyond the current limited trigger slice,
2. richer domain-policy/tool/media/public-life systems,
3. deeper debug/replay/state-injection infrastructure,
4. larger character import / publish / commissioning workflows,
5. fuller public-life topology, privacy, and salience contracts.

The highest-value next work that can still be built without new infrastructure is:

1. domain-policy deepening,
2. regression matrix expansion,
3. broader trigger-matrix realization,
4. additional optional-block / tool-context hardening,
5. incremental debug surface expansion short of full replay/state-injection.

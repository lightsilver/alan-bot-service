# Behavior Kernel Limited Entry Design

## Goal

Let `user_message` begin entering the new behavior kernel in a **limited** mode that improves long-horizon state continuity and companionship scaffolding without prematurely enabling higher-risk side effects.

## Context

The new-version Alan engine already has:

- behavior runtime state + bootstrap
- event processor
- planner contract
- S2 prompt/validation contract
- public-life and public-profile systems
- control-plane bootstrap convergence
- debug surface for control-plane inspection
- entry-guard contract and audit metadata

The main remaining gap is that real private-chat user traffic still runs through the legacy coordinator pipeline as the full path.

## Philosophy Alignment

This slice does **not** compare the new kernel against legacy Alan or ST.

It assumes:

- short-term rhetorical sharpness may lag initially
- the purpose of the redesign is better long-term continuity, emotional persistence, relationship growth, and companionship feel
- rollout decisions must be based on hard correctness and experiential stability, not side-by-side short-term showmanship

## Core Principle

`limited` entry means:

> the event may enter the new behavior kernel for stateful understanding and structured behavior shaping, but it may not yet unlock the full set of higher-risk execution side effects.

This is not a partial fallback to legacy philosophy; it is an intentionally constrained mode inside the **new** architecture.

## What `limited` Enables in Phase 1

For `user_message`, `limited` should allow:

1. runtime state read
2. intake/time/update mechanics required for coherent state absorption
3. event interpretation result consumption
4. planner execution and structured blueprint generation
5. trace/debug/audit visibility for the kernel-side decision path

## What `limited` Does Not Yet Enable in Phase 1

For `user_message`, `limited` should not yet automatically enable:

1. public-life side effects
2. media payload side effects
3. tool orchestration side effects
4. wider trigger-family admission beyond `user_message`

The purpose is to let the new kernel begin shaping long-term state and behavioral structure without forcing every attached side system into the same first rollout slice.

## Why This Helps User Experience

This slice starts improving the things users will feel over time:

- the character remembers the emotional direction of the relationship more coherently
- pauses, waiting, and follow-through become more structurally consistent
- planning becomes less ad-hoc and more identity-shaped
- the character can start feeling like one evolving being instead of a sequence of isolated responses

At the same time, it avoids early rollout damage from activating still-risky outward side effects too broadly.

## Architecture

### 1. Entry guard remains the admission boundary

The `Behavior Kernel Entry Guard` decides among:

- `reject`
- `limited`
- `full`

For this slice, `user_message` may be admitted as `limited` when hard readiness guarantees pass.

### 2. Kernel-limited path should be explicit

Do not silently overload the legacy path.

Create a small, explicit kernel-limited execution path that:

1. reads runtime state
2. applies intake / event processing
3. runs planner
4. returns kernel audit/blueprint metadata
5. keeps high-risk side effects off

This path may still coexist with the legacy full reply path while the rollout is incomplete.

### 3. Side-effect suppression must be explicit

If `limited` mode suppresses capabilities, the reason should be architectural, not accidental.

At minimum, audit/debug output should make it clear that:

- kernel limited entry happened
- certain capability families were intentionally not allowed

## Suggested Audit Shape

Extend the kernel entry audit to include a small allowed-capability view such as:

- `state_update_allowed`
- `planner_allowed`
- `s2_execution_allowed`
- `public_life_side_effects_allowed`
- `tool_side_effects_allowed`
- `media_side_effects_allowed`

These do not need to be globally generalized yet; they only need to be explicit enough to explain limited-mode behavior.

## Initial Trigger Scope

This slice should only handle:

- `user_message`

Do not widen to `proactive_authorized` until the `user_message` limited path is stable and well understood.

## Acceptance Criteria

1. `user_message` can be admitted in `limited` mode.
2. `limited` mode is explicit and auditable.
3. stateful kernel processing begins without enabling higher-risk side effects.
4. no comparison-based scoring against legacy/ST influences admission.
5. traces/debug output make the limited admission understandable.

## Non-Goals

- full kernel main-path replacement
- immediate expansion to all triggers
- quality-vs-legacy/ST gating
- UI rollout controls
- broad analytics dashboards

## Recommended Order

1. add failing tests for `limited` admission contract
2. implement the pure limited-mode decision shape
3. add a minimal kernel-limited execution path for `user_message`
4. extend audit/trace/debug visibility
5. verify the slice before widening trigger scope

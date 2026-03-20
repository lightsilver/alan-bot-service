Date: 2026-03-12

# Stage Debug and Trace Completeness Design

## Goal

Close the F1 slice of Section 12 by hardening the current debug and trace surfaces into a clearer stage-debug contract, without attempting the broader replay/state-injection platform from Sections 12.5 through 12.7.

This phase focuses on spec Sections:

1. `12.4` Step Debug APIs
2. `12.8` Debug Capability Levels
3. `12.9` Synthetic vs Real Run Classification

It also includes the minimum trace-completeness work needed to make those surfaces coherent with `12.3` and `12.10`.

This phase does **not** build:

1. first-class replay endpoints
2. state injection write paths
3. override contracts for downstream stages
4. a new observability platform

## 1. Current Implementation Audit

## 1.1 What exists now

Current debug HTTP surfaces already in [debug.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/debug.ts) and [api-v1.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/api-v1.ts):

1. trace list/detail
   - `GET /debug/traces`
   - `GET /debug/traces/:id`
   - forwarded through `/api/v1/debug/traces` and `/api/v1/debug/traces/:id`
2. aggregated state/control-plane/debug exports
   - `GET /debug/state`
   - `GET /debug/control-plane/runtime`
   - `GET /debug/control-plane/public-profile`
   - `GET /debug/control-plane/compare`
   - `GET /debug/export`
3. broad simulation/debug helpers
   - `POST /api/v1/debug/simulate`
   - `POST /api/v1/debug/behavior/public-life/simulate`
4. WI explain and fault-injection surfaces

Current trace persistence:

1. local traces use [traces.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/traces.ts)
2. PG traces use [clawti-observability-pg.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/pg/clawti-observability-pg.ts)
3. both store a single `PipelineTraceRecord` shape

Current trace content:

1. event
2. decision and actions
3. impulse and emotion before/after
4. S1 raw output and prompt
5. S2 prompt and output
6. WI scores
7. fault-injection summary
8. metrics
9. `kernel_entry`
10. goal/public-life summaries when available

That means the system is already materially observable, but still oriented around a single pipeline trace record rather than the spec’s stage-debug contract.

## 1.2 What is missing against Section 12

### 12.4 Step Debug APIs

Missing:

1. no `POST /debug/s1`
2. no `POST /debug/planner`
3. no `POST /debug/s2`
4. current `/debug/simulate` runs a broad end-to-end path rather than an isolated stage path
5. current stage business outputs are not returned in a standard stage-debug envelope

### 12.8 Debug Capability Levels

Current state:

1. the system has `debug_mode: boolean`
2. some routes are disabled when `debug_mode` is off
3. PG debug export intentionally still works in some paths even when local `debug_mode` is off, because those routes are forwarded at the product adapter level

Missing:

1. no explicit capability level enum or numeric level
2. no runtime field that says which debug level is active
3. no route-level policy that maps capabilities to specific endpoint families

### 12.9 Synthetic vs Real Run Classification

Current state:

1. debug/simulate exists in practice
2. fault-injection and debug/test paths exist in practice
3. traces currently do not carry a formal `run_kind`

Missing:

1. no trace-level `run_kind`
2. no audit-level `run_kind`
3. no uniform distinction between real user traffic, replay-like simulation, and future override/injected runs

## 1.3 Trace completeness relative to 12.3 / 12.10

The current trace is useful, but incomplete relative to the spec’s required stage envelope:

1. no trace schema version field
2. no explicit `t0..t8` stage envelope
3. `kernel_entry` provides strong limited-path summaries, but the trace does not explicitly classify:
   - `run_kind`
   - debug capability level
   - synthetic vs real
4. stage-normalization results are partly present, but not grouped into a stage-debug contract
5. S1/planner/S2 can be inspected indirectly, but not through dedicated stage records or stage APIs

## 2. Design Objective

Build a Phase-1 stage-debug contract on top of the current infrastructure, not beside it.

That means:

1. keep `TraceWriter` and PG observability tables
2. keep current debug routes as the transport base
3. add explicit stage-debug endpoints
4. add `run_kind` and `debug_capability_level` metadata
5. add a minimal trace envelope upgrade that is backward-compatible with current records

## 3. Recommended Approach

Recommended approach:

1. extend the current trace schema with a small execution envelope
2. add stage-debug endpoints to the existing debug route family
3. classify every run with `run_kind`
4. add a small capability resolver based on config/environment, not a new auth platform

Why:

1. existing runtime pieces already expose most of the required internals
2. the current system already persists traces in both local and PG paths
3. the user asked for F1 work, so the right move is shape and contract hardening, not full replay/injection

Rejected approach:

1. build replay/state-injection together with stage APIs now
   - reject because that collapses F1 and F2/F3 into one oversized slice
2. leave `debug_mode` as the only contract
   - reject because it cannot express the spec’s capability ladder or synthetic classification rules

## 4. Proposed Debug API Surfaces

## 4.1 Add Stage-Isolated Endpoints

Add these local debug routes in [debug.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/debug.ts):

1. `POST /debug/s1`
2. `POST /debug/planner`
3. `POST /debug/s2`

Mirror them through API v1 forwarding in [api-v1.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/api-v1.ts):

1. `POST /api/v1/debug/s1`
2. `POST /api/v1/debug/planner`
3. `POST /api/v1/debug/s2`

## 4.2 Expected behavior

### `/debug/s1`

Input:

1. event content/trigger/timestamp
2. scope identifiers
3. optional domain profile

Behavior:

1. load state snapshot
2. run Time Sync
3. run Event Processor
4. run S1 interpretation adapter path
5. return business output plus debug envelope

Return should include:

1. prepared state snapshot summary
2. Time Sync result
3. event-context result
4. S1 output
5. stage trace summary
6. `run_kind = synthetic`

### `/debug/planner`

Input:

1. prepared runtime state
2. prepared S1 interpretation output
3. trigger metadata
4. optional domain policy override limited to debug-only input fields if allowed by capability level

Behavior:

1. do not run S2
2. run planner only
3. return planner blueprint and normalization summary

Return should include:

1. planner plan
2. rule id / rule summary
3. domain-policy summary
4. normalization results
5. stage trace summary
6. `run_kind = synthetic`

### `/debug/s2`

Input:

1. prepared state
2. prepared planner blueprint
3. optional interpretation summary
4. optional domain policy summary

Behavior:

1. do not run Time Sync or planner
2. run only constrained S2 assembly + execution + validation
3. return final text result and validation envelope

Return should include:

1. prompt summary
2. raw generated text metadata
3. validator result
4. enforcement classification if applied
5. stage trace summary
6. `run_kind = synthetic`

## 4.3 Envelope contract

All three stage endpoints should return:

```ts
{
  ok: true,
  data: {
    stage: 's1' | 'planner' | 's2',
    business_output: unknown,
    debug: {
      run_kind: 'synthetic',
      debug_capability_level: 1 | 2 | 3,
      trace_version: 2,
      synthetic_reason: 'stage_debug',
      stage_trace: unknown,
    }
  }
}
```

Reason:

1. matches the spec’s “business output + debug envelope”
2. keeps the stage APIs clearly distinct from ordinary product traffic

## 5. Synthetic vs Real Run Classification

## 5.1 Add `run_kind`

Extend trace and audit surfaces with:

```ts
type RunKind = 'real' | 'replay' | 'synthetic' | 'injected' | 'overridden';
```

Where it should live:

1. trace record root
2. `kernel_entry` audit as a compact field
3. debug endpoint envelopes

## 5.2 Phase-1 classification rules

Minimal rules for this phase:

1. ordinary engine/chat execution => `real`
2. `/debug/s1`, `/debug/planner`, `/debug/s2` => `synthetic`
3. existing `/debug/simulate` => `synthetic`
4. future replay endpoints => `replay`
5. future state injection => `injected`
6. future explicit override usage => `overridden`

Important rule:

1. any future run with injection or overrides automatically loses `real`

## 5.3 Analytics isolation

This phase does not need a new analytics sink.

Minimal rule:

1. `run_kind !== 'real'` must be present in traces and returned debug payloads
2. downstream analytics/export consumers can then filter non-real runs safely

That is enough for F1 without redesigning metrics storage.

## 6. Debug Capability Levels

## 6.1 Add explicit capability resolver

Introduce a small runtime resolver, for example:

```ts
type DebugCapabilityLevel = 0 | 1 | 2 | 3;
```

Initial resolution inputs can stay simple:

1. environment/config
2. existing `debug_mode`
3. optional product adapter policy for PG-scoped routes

## 6.2 Phase-1 behavior mapping

Recommended mapping:

1. `Level 0`
   - traces detail only
   - redacted or standard debug read routes
   - no stage-debug POST endpoints
2. `Level 1`
   - full trace detail
   - stage-debug endpoints
   - no state injection or overrides
3. `Level 2`
   - reserve for future injection/override work
4. `Level 3`
   - reserve for full sandbox/replay bypass work

This phase only needs to implement `Level 0` and `Level 1` concretely.

## 6.3 Why this is enough now

Because the spec gap today is not lack of a complex permissions system. It is lack of an explicit capability contract.

So the smallest correct move is:

1. add the concept,
2. expose the active level in debug responses and traces,
3. gate new stage endpoints on it.

## 7. Trace Completeness Improvements Feasible Now

## 7.1 Add trace envelope metadata

Extend `PipelineTraceRecord` with:

1. `trace_version`
2. `run_kind`
3. `debug_capability_level`
4. `synthetic_reason?: string`

This is feasible now because:

1. both local and PG traces already store JSON blobs
2. no storage schema migration beyond compatible JSON content is required

## 7.2 Add stage summaries, not a full new trace platform

Do not replace the existing trace record with a fully nested `t0..t8` object yet.

Instead add a compact optional `stage_debug` block, for example:

```ts
stage_debug?: {
  t0_state?: unknown;
  t1_time_sync?: unknown;
  t2_event_context?: unknown;
  t3_s1_output?: unknown;
  t4_planner_output?: unknown;
  t5_tool_orchestration?: unknown;
  t6_s2_execution?: unknown;
  t7_delivery?: unknown;
  t8_final_state?: unknown;
}
```

Phase-1 guidance:

1. populate only the stages the current execution actually computes
2. allow stage-debug endpoints to return one focused stage summary
3. avoid trying to backfill every historical trace immediately

## 7.3 What is realistically available now

Feasible immediately:

1. `t0_state`
   - runtime state snapshot or summarized identity/temporal/relationship block
2. `t1_time_sync`
   - output of Time Sync where available
3. `t2_event_context`
   - event packaging / ingestion summaries already exposed by behavior intake and event processor
4. `t3_s1_output`
   - legacy S1 raw plus limited mapped interpretation
5. `t4_planner_output`
   - limited planner output and normalization summary
6. `t6_s2_execution`
   - prompt summary, attempted flag, failure reason, validator outcome
7. `t7_delivery`
   - segments, artifact bundle summary, delivery commit result
8. `t8_final_state`
   - persisted state summary/delta

Still partial even after this phase:

1. `t5_tool_orchestration`
   - remains mostly planned-only because tool execution does not exist on the limited path

## 7.4 Trace completeness recommendation

For F1, add enough structured stage slots to support:

1. stage-debug endpoint payloads
2. clearer replay planning later
3. synthetic vs real trace discrimination

Do not attempt:

1. perfect deterministic replay
2. exact full-state snapshots at every stage for all products

## 8. Integration Plan

## 8.1 Local debug routes

Primary files:

1. [debug.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/debug.ts)
2. [api-v1.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/routes/api-v1.ts)

## 8.2 Trace model

Primary files:

1. [traces.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/traces.ts)
2. [clawti-observability-pg.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/pg/clawti-observability-pg.ts)
3. limited-path runtime patch points in [engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/engine.ts) and [clawti-engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/pg/clawti-engine.ts)

## 8.3 Capability resolver

Primary files:

1. [config.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/config.ts)
2. route-level gating in debug/API v1

## 9. Priority Ordering

## P1

1. add `run_kind` and `debug_capability_level` to traces and debug payloads
2. add explicit stage-debug endpoints for `/debug/s1`, `/debug/planner`, `/debug/s2`
3. gate them behind an explicit capability resolver

Why first:

1. highest spec coverage per unit of code
2. reuses current infrastructure
3. unblocks future replay/injection work cleanly

## P2

1. add compact `stage_debug` subrecords to traces for `t0`, `t1`, `t3`, `t4`, `t6`, `t7`, `t8`
2. improve trace exports and API detail payloads to surface these fields

Why second:

1. improves glass-box debugging without changing product runtime behavior
2. still buildable with current runtime data

## P3

1. reconcile `/debug/simulate` with the new stage-debug model
2. classify all existing simulate/debug paths uniformly as `synthetic`
3. prepare replay-compatible trace lookups

Why third:

1. mostly cleanup and consistency work after the core contract exists

## Deferred beyond this phase

1. replay endpoints
2. state injection
3. override families
4. full determinism envelope enforcement

## 10. Test Requirements For Follow-up Implementation

Required tests:

1. `/debug/s1` does not execute planner or S2
2. `/debug/planner` accepts prepared state + S1 and returns planner only
3. `/debug/s2` accepts prepared planner input and returns constrained output only
4. traces written by stage-debug endpoints carry `run_kind = synthetic`
5. ordinary chat/runtime runs carry `run_kind = real`
6. debug capability level gating blocks stage-debug routes at `Level 0`
7. trace detail and export routes include `trace_version`, `run_kind`, and `debug_capability_level`

## 11. Scope Boundary

After this phase, the system should have:

1. explicit stage-debug HTTP surfaces
2. a real `run_kind` contract
3. a real debug capability level contract
4. more complete trace metadata for current infrastructure

After this phase, the system will still not have:

1. replay execution APIs
2. state injection
3. override contracts
4. full synthetic sandboxing

That keeps this work in the F1 band while making the later replay/injection phases materially easier.

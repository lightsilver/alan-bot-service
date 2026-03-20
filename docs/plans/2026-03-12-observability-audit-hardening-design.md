Date: 2026-03-12

# Observability Audit Hardening Design

## Goal

Harden Gap H for the current limited behavior-kernel path by making the existing `kernel_entry` audit object complete enough for debugging, replay-oriented diagnosis, and degraded/drop-path inspection.

This slice stays intentionally narrow:

1. complete the current limited-path audit envelope,
2. improve field completeness on success, fallback, drop, and failure paths,
3. avoid introducing a separate observability platform or replay service,
4. preserve the current trace writer and PG observability persistence model.

Recommended approach:

- keep `kernel_entry` as the compact per-run behavior-kernel audit summary,
- add the missing deterministic execution fields to it,
- ensure it is populated on all limited-path outcomes, not only happy-path completions,
- leave full raw traces in `TraceWriter` and PG observability as the deeper layer.

## 1. Spec Audit

## 1.1 What the spec requires for observability

Across Sections 10.7-10.8, 11, and 12, the behavior engine must expose:

1. stage-visible execution,
2. explicit rule and policy paths,
3. degraded/fallback/rollback decisions,
4. replay-safe auditability,
5. no hidden critical state transitions.

The strongest observability requirements come from Section 12:

1. every major module exposes:
   - input snapshot,
   - key derived values,
   - output result,
   - state delta,
   - triggered rule/policy path.
2. every meaningful run can produce a structured trace object.
3. trace must distinguish internal success from user-visible delivery success.
4. normalization, fallback, rollback, and failure-policy decisions must be explicit.
5. replay and stage isolation are first-class capabilities.

## 1.2 What this means for `kernel_entry`

For the current limited-path slice, `kernel_entry` does not need to duplicate the full trace object.

But it does need to be a reliable top-level audit summary that answers:

1. why the kernel path was or was not entered,
2. what limited-path interpretation/planner branch was chosen,
3. whether S2 was attempted and what happened,
4. whether delivery committed,
5. whether failure policy was invoked and how it resolved,
6. whether domain policy constrained the run,
7. whether ownership/invariant assertions passed.

That is the minimum “glass box” summary surface for this slice.

## 1.3 User-requested audit requirements for this slice

The user explicitly requires that every limited-path execution produce a complete `kernel_entry` audit record containing:

1. trigger,
2. S1 interpretation,
3. planner rule/act,
4. S2 attempt/result,
5. delivery outcome,
6. failure-policy decision if any,
7. domain-policy summary,
8. ownership assertions passed.

Also:

1. replay-safe runs with the same inputs and state snapshot should produce the same audit,
2. degraded/fallback/dropped paths must also produce audit records.

## 2. Current Code Audit

## 2.1 What `kernel_entry` contains today

`BehaviorKernelEntryAudit` in `src/behavior/entry-guard.ts` currently includes:

1. entry admission:
   - `accepted`
   - `entry_mode`
   - `reject_reasons`
2. proactive admission summary:
   - `proactive`
3. domain policy audit:
   - `domain_policy`
4. capability flags:
   - `capabilities`
5. limited-path summary fields:
   - `limited_behavior_stance`
   - `limited_act_type`
   - `limited_rule_id`
   - `limited_rule_summary`
   - `limited_decision_summary`
   - `limited_reason_family`
   - `limited_stability_band`
   - `limited_content_frame`
   - `limited_decision_basis`
   - `limited_reply_enforcement`
   - `limited_reply_validation_errors`
   - `limited_s2_attempted`
   - `limited_s2_act_eligible`
   - `limited_s2_source`

This is already useful, but it is not yet a complete execution audit summary.

## 2.2 Where `kernel_entry` is built and patched

Current write path:

1. initial admission summary comes from `decideBehaviorKernelEntry()` in:
   - `src/server/engine.ts`
   - `src/storage/pg/clawti-engine.ts`
2. limited-path fields are patched in later after planner/S2/enforcement,
3. final `kernel_entry` is patched into:
   - local JSONL traces via `TraceWriter.patchById()`
   - PG observability via `persistClawtiObservability()`
   - API/debug payloads that surface trace/kernel-entry data.

This means `kernel_entry` is already the canonical summary object for the limited path. The gap is field completeness, not missing plumbing.

## 2.3 What already exists elsewhere in traces

Outside `kernel_entry`, the trace system already stores:

1. event trigger/content/metadata,
2. raw `system1_output_raw`,
3. optional `s1_input`, `s2_input`, `s2_output`,
4. metrics,
5. decision/actions/reply,
6. goal runtime,
7. public-life bridge result.

This is important because the missing fields in `kernel_entry` should only be the compact execution summary fields. The design should not duplicate large raw payloads already stored elsewhere.

## 3. Gaps Relative To Spec And Requested Scope

## 3.1 Trigger is not explicit inside `kernel_entry`

The run trigger exists in the trace event and result context, but not in `BehaviorKernelEntryAudit` itself.

That makes `kernel_entry` less self-contained than the requested contract.

## 3.2 S1 interpretation is only partially summarized

Current `kernel_entry` has:

- `limited_behavior_stance`
- `limited_decision_basis`

But it does not explicitly record a stable S1 audit summary such as:

1. interaction read,
2. primary meaning,
3. significance,
4. signal tuple,
5. whether S1 was degraded.

The trace has raw `system1_output_raw`, but the compact audit object does not expose a deterministic S1 summary block.

## 3.3 S2 result is incomplete

Current fields only show:

1. whether limited S2 was attempted,
2. whether the act was eligible,
3. the final source (`generated`, `fallback_template`, `dropped`).

What is missing:

1. S2 failure node or result classification,
2. whether S2 transport failed vs output was invalid,
3. whether a failure-policy decision shaped the result,
4. whether S2 was skipped because entry/planner/drop happened before it mattered.

## 3.4 Delivery outcome is not recorded explicitly

Current `kernel_entry` does not expose:

1. whether a delivery attempt was staged,
2. whether delivery committed,
3. whether send-side rollback/cleanup was applied,
4. whether no-send was intentional vs failure-driven.

This is a core spec gap because Sections 11 and 12 require distinguishing internal success from user-visible delivery success.

## 3.5 Failure-policy decision is not first-class

Current runtime now computes failure-policy decisions in several limited branches, but `kernel_entry` only gets the resulting enforcement/errors, not the decision itself.

Missing fields:

1. failure node,
2. strategy,
3. degraded-continue flag,
4. fallback allowed or not,
5. audit reason.

Without that, the audit summary cannot explain why fallback vs drop vs error happened.

## 3.6 Ownership assertion success is invisible

Ownership/invariant assertions now protect the limited path, but there is no audit field proving:

1. which stages were checked,
2. whether all passed.

This is a direct gap against the user’s requested audit contract.

## 3.7 Failure/drop paths are inconsistent in completeness

Happy-path limited executions usually end up with:

- rule,
- act,
- enforcement,
- S2 flags.

But several degraded/drop paths still lack complete summaries:

1. entry-guard rejection before limited execution,
2. proactive planner rejection (`UNSUPPORTED_PROACTIVE_ACT`),
3. proactive S2 invalid output drop,
4. reactive fallback after S2/validator failure,
5. any future delivery-commit failure path.

The object exists, but the same audit categories are not always populated across these outcomes.

## 3.8 Replay-safety is only implicit

Current replay safety is implicit because traces carry:

1. event,
2. system1 raw output,
3. planner-derived audit fields,
4. some S2 inputs/outputs.

But `kernel_entry` does not explicitly include a deterministic summary of:

1. trigger class,
2. domain profile,
3. normalized planner rule/act,
4. S2 result classification,
5. delivery outcome classification.

That means comparing two runs for replay parity requires cross-reading multiple trace fields rather than one compact execution summary.

## 4. Recommended Approach

## 4.1 Keep `kernel_entry` as the compact execution audit summary

Do not build a separate audit object.

Instead:

1. extend `BehaviorKernelEntryAudit`,
2. populate the new fields in the existing patch points,
3. let trace persistence continue to store `kernel_entry` as part of the full trace.

This is the narrowest way to close the gap.

## 4.2 Add a small set of missing summary blocks

Recommended additions to `BehaviorKernelEntryAudit`:

### A. Trigger summary

```ts
trigger_class?: 'user_message' | 'direct_message' | 'proactive_authorized';
```

Purpose:

- makes the audit self-contained,
- helps replay parity comparisons.

### B. S1 summary

```ts
s1_audit?: {
  degraded: boolean;
  interaction_read: string;
  primary_meaning: string;
  significance: number;
  signals: {
    warmth: number;
    engagement: number;
    repair: number;
    boundary: number;
  };
};
```

Purpose:

- provides a stable compact interpretation summary without duplicating raw S1 output.

### C. Failure-policy summary

```ts
failure_policy?: {
  failure_node: string;
  strategy: string;
  audit_reason: string | null;
  mark_degraded: boolean;
  allow_safe_template_fallback: boolean;
  allow_graceful_degraded_continue: boolean;
} | null;
```

Purpose:

- makes fallback/drop/error behavior explicit in the audit layer.

### D. Delivery audit

```ts
delivery_audit?: {
  attempted: boolean;
  committed: boolean;
  outcome: 'not_attempted' | 'committed' | 'dropped_before_delivery' | 'rolled_back' | 'failed';
};
```

Purpose:

- closes the “internal success vs user-visible delivery success” gap.

### E. Ownership audit

```ts
ownership_audit?: {
  asserted: boolean;
  passed: boolean;
  stages: Array<'event_ingestion' | 'event_processor' | 'time_sync' | 'event_settlement' | 'delivery_commit'>;
};
```

Purpose:

- proves state hardening actually ran on this execution path.

## 4.3 Keep replay-safe determinism at the summary layer

For this slice, replay-safe does not mean the whole engine becomes deterministic.

It means the audit summary should be deterministic given:

1. the same trigger/event,
2. the same pre-state snapshot,
3. the same S1 output,
4. the same planner path,
5. the same S2 result classification,
6. the same delivery outcome.

So the design should prefer normalized categorical fields over prose where possible.

Examples:

- `failure_policy.strategy` instead of only free-form text,
- `delivery_audit.outcome` instead of only inferred result,
- `trigger_class` instead of pulling trigger from the trace envelope,
- compact S1 signal tuple instead of raw prompt text.

## 5. Minimal Changes Needed

## 5.1 Extend `BehaviorKernelEntryAudit`

Add the five summary blocks above in:

- `src/behavior/entry-guard.ts`

This is the schema anchor.

## 5.2 Introduce tiny audit helper builders

Recommended small helpers:

- `buildKernelS1Audit(...)`
- `buildKernelFailurePolicyAudit(...)`
- `buildKernelDeliveryAudit(...)`
- `buildKernelOwnershipAudit(...)`

These should be small pure helpers, likely in a new narrow module under `src/server/` or `src/behavior/`.

Why:

- avoid repeated hand-built object assembly in both workspace and PG engines,
- keep the fields aligned across both runtimes.

## 5.3 Populate audit on all limited-path branches

Minimum required call sites:

1. initial kernel-entry creation in `src/server/engine.ts`
2. initial kernel-entry creation in `src/storage/pg/clawti-engine.ts`
3. reactive limited path after planner/S2/enforcement
4. proactive planner-drop branch
5. proactive S2/enforcement drop branch
6. delivery commit success branch
7. no-delivery branches after enforcement/drop/fallback

The core rule is:

- every limited-path run that reaches kernel execution should leave a complete audit summary,
- even when reply emission never happens.

## 5.4 Thread failure-policy summary explicitly

Where runtime already resolves failure policy, record it into `kernel_entry.failure_policy`.

This now applies in:

- reactive S2 failure classification,
- proactive planner rejection,
- proactive S2 invalid/transport failure,
- any future delivery-failure handling already routed through the limited flow.

## 5.5 Record ownership assertion success once, not per property

Do not build a deep ownership telemetry system.

For this slice, just record:

1. whether ownership assertions were active,
2. which stage assertions ran for this branch,
3. whether they passed.

If an assertion throws, the run already fails. The audit value here is making successful guarded runs visible.

## 6. Mapping Current Runtime To The Proposed Audit

## 6.1 Already present and should stay

Keep these existing fields:

1. `domain_policy`
2. `proactive`
3. `capabilities`
4. `limited_*` planner and enforcement summary fields

They are already useful and widely surfaced.

## 6.2 Fields that should be added

Add:

1. `trigger_class`
2. `s1_audit`
3. `failure_policy`
4. `delivery_audit`
5. `ownership_audit`

These are the minimum missing audit categories relative to the requested contract.

## 6.3 Happy-path expected completeness

For a successful reactive limited reply, `kernel_entry` should show:

1. trigger class,
2. S1 summary,
3. planner rule and act,
4. S2 attempted/result,
5. delivery committed,
6. no failure-policy decision or `failure_policy: null`,
7. domain policy summary,
8. ownership assertions passed.

## 6.4 Degraded/fallback path expected completeness

For a reactive safe fallback:

1. same trigger/S1/planner summary,
2. `failure_policy` describing the S2 constraint/transport handling,
3. `limited_reply_enforcement = safe_fallback`,
4. `delivery_audit.committed = true` if fallback was actually sent,
5. ownership assertions passed.

## 6.5 Dropped path expected completeness

For proactive drop:

1. trigger class,
2. S1 summary if available,
3. planner rule/act or planner-drop reason,
4. `failure_policy` showing `DROP_AND_AUDIT`,
5. `delivery_audit.outcome = dropped_before_delivery`,
6. ownership assertions passed for any stages that ran.

## 7. Test Coverage Requirements

Implementation should add tests proving:

1. successful reactive limited run produces complete `kernel_entry` blocks,
2. reactive fallback run still produces complete `kernel_entry`,
3. proactive planner rejection still produces complete `kernel_entry`,
4. proactive S2 invalid-output drop still produces complete `kernel_entry`,
5. traces patched after execution include the completed `kernel_entry`,
6. PG observability persistence stores the completed `kernel_entry`,
7. ownership audit stages match the actual branch taken.

This should be done mostly in existing engine integration suites, not by creating a new observability harness.

## 8. Out Of Scope

This design does not attempt to:

1. build replay APIs,
2. add state injection/debug override endpoints,
3. redesign the full trace schema into explicit `t0..t8` blocks,
4. persist full state snapshots into `kernel_entry`,
5. introduce a new observability database model,
6. duplicate raw S1/S2 payloads already stored in traces.

## 9. Decision Summary

Gap H should be closed by making `kernel_entry` a complete compact execution audit summary for the limited path.

Minimum additions:

1. explicit trigger class,
2. compact S1 audit summary,
3. explicit failure-policy summary,
4. explicit delivery outcome summary,
5. explicit ownership assertion summary.

This keeps the scope narrow, aligns with the spec’s glass-box requirements, improves replay comparability, and ensures degraded/drop paths are observable instead of only happy-path runs.

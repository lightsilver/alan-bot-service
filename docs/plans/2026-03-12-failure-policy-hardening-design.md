Date: 2026-03-12

# Failure Policy Hardening Design

## Goal

Harden Gap G for the current limited behavior-kernel path by making trigger-dependent failure policy more explicit, more spec-aligned, and more reusable across the real limited runtime flow.

This slice is intentionally narrow:

1. limited-path behavior-kernel execution only,
2. `user_message`, `direct_message`, and `proactive_authorized` as the primary trigger classes,
3. no reopening of broad legacy route cleanup,
4. no full tool/media/public-life failure-platform rewrite.

Recommended approach:

- keep `src/behavior/failure-policy/index.ts` as the canonical router,
- expand it to cover the actual limited-path nodes and trigger semantics more precisely,
- then route limited-path orchestration through it instead of relying on scattered local behavior.

## 1. Spec Audit: Sections 11.7 through 11.10

## 1.1 What the spec requires

The spec defines failure policy across four dimensions:

1. failure node,
2. trigger class,
3. resolution strategy,
4. required cleanup to prevent ghost state.

The key trigger-dependent contracts for the current V1 limited path are:

- `user_message` / `direct_message`
  - explicit user-facing failure semantics,
  - safe fallback allowed only where policy permits,
  - rollback/error when fallback is not allowed,
  - no ghost await contract or false `last_character_message_at`.

- `proactive_authorized`
  - no fake degraded user-visible fallback,
  - drop and audit,
  - no state corruption if generation or delivery fails.

- S1 failure
  - spec table says transport/schema failures have retry/drop/fail-fast branches,
  - but the user specifically wants the current hardening slice to preserve graceful degradation rather than blocking execution.

- planner rejection/failure
  - trigger-dependent handling,
  - no S2 path,
  - no await contract creation.

- S2 invalid output / constraint failure
  - one safe retry only where explicitly allowed,
  - otherwise trigger-dependent rollback/drop behavior.

## 1.2 Anti-ghost rules that remain mandatory

Regardless of trigger, the spec is strict about send-side cleanup:

1. no active await contract for a message that was not truly emitted,
2. no false `last_character_message_at` advance,
3. no fake successful outgoing reply record,
4. internal traces may exist even when user-visible emission fails.

These rules are already partly enforced in the current limited path and must stay central in this design.

## 2. Current Implementation Audit

## 2.1 Current `resolveFailurePolicy()` coverage

`src/behavior/failure-policy/index.ts` already has:

1. the correct node vocabulary from spec Section 11.4,
2. the correct strategy vocabulary from Section 11.5,
3. a mostly reasonable trigger split between user-facing, proactive, and internal,
4. cleanup flags for:
   - ghost await prevention,
   - false timestamp prevention,
   - blocking normal S2 path,
   - staged tool-result cleanup.

The current router is strongest on:

- S1 transport/schema retry branches,
- S2 transport fallback vs rollback,
- delivery cleanup flags,
- blocking vs non-blocking tool semantics.

## 2.2 Where runtime behavior lives today

The main limited-path runtime behavior is not actually driven by the router yet.

Current behavior is spread across:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`
- `src/server/behavior-kernel-limited-s2-execution.ts`
- `src/server/behavior-kernel-limited-reply.ts`
- `src/behavior/delivery/commit.ts`

In practice:

1. proactive S2 failure becomes drop because `enforceLimitedReply(... on_failure: 'drop')` is hardcoded,
2. reactive S2 invalid output becomes safe fallback because `enforceLimitedReply()` defaults to fallback,
3. `runLimitedS2Execution()` collapses both transport failure and unusable output into one coarse `S2_EXECUTION_FAILED`,
4. planner-level proactive act rejection is handled in `runBehaviorKernelLimitedProactiveEntry()` as a local drop path,
5. entry-guard/policy rejection happens before this router and has separate audit semantics,
6. delivery rollback is enforced by commit/rollback mechanics and ownership checks rather than by the failure-policy router.

## 2.3 Current tests

`src/behavior/failure-policy/__tests__/failure-policy.test.ts` currently covers only a small portion of the matrix:

1. S1 transport retry then fail-fast,
2. proactive silent drop on exhausted S1 transport,
3. repairable schema retry,
4. user-facing S2 transport without fallback,
5. explicit fallback for direct message,
6. S2 constraint retry vs rollback,
7. blocking vs non-blocking tool failure.

What is not covered directly:

1. planner failure semantics by trigger,
2. proactive `drop_and_audit` vs `silent_drop` nuance,
3. delivery commit failure behavior,
4. graceful S1 degradation behavior for the limited runtime,
5. mapping from actual limited runtime failure sites to policy nodes.

## 3. Gap Analysis Against Spec

## 3.1 The router is not yet the real authority

The biggest gap is architectural:

- the repo has a policy table,
- but the limited runtime does not consistently ask it what to do.

This means Section 11 is documented in code, but not yet the canonical decision layer for actual execution.

## 3.2 Current trigger classification is too broad for the user-facing V1 slice

`isUserFacing()` currently includes `monetization_event`.

That is not harmful by itself, but it is wider than the current V1 limited-path convergence target. For this slice, the important primary contracts are:

- `user_message`
- `direct_message`
- `proactive_authorized`

The design should focus on those explicitly, with internal triggers remaining table-supported but not the main runtime integration target.

## 3.3 S1 behavior is intentionally different from the strict table

The frozen spec table treats exhausted S1 failures as blocking:

- user-facing: fail fast,
- proactive: silent drop,
- internal: drop and audit.

Current product reality is looser:

- legacy pipeline already supports degraded/fallback S1 behavior,
- limited runtime currently receives a `system1` result from upstream rather than managing the transport/recovery chain itself,
- the user explicitly wants “S1 failure should not block execution (degrade gracefully)” in this hardening slice.

This is the main place where current desired behavior is narrower and more pragmatic than the strict table wording.

Design implication:

- the failure-policy layer should distinguish `hard_s1_failure_no_degraded_output` from `s1_degraded_but_usable`,
- only the former should block the limited planner path.

## 3.4 Planner failure and planner rejection are underspecified in current runtime terms

The router has `PLANNER_FAILED`, but the actual limited path has multiple planner-adjacent rejection modes:

1. hard planner construction failure,
2. proactive act rejection after planning (`UNSUPPORTED_PROACTIVE_ACT`),
3. domain-policy normalization or preemption before/around planner output,
4. reply enforcement rejection after S2 validation, which is currently not represented as planner failure.

The current code handles these in separate local branches. That is workable, but it weakens Section 11 coverage.

## 3.5 S2 transport and S2 invalid output are too coarsely modeled in runtime

`runLimitedS2Execution()` returns only:

- success with reply, or
- `failure_reason: 'S2_EXECUTION_FAILED'`.

That loses the distinction between:

1. transport failure,
2. empty/degrade-text output,
3. validator/constraint failure,
4. semantic risk block,
5. content-frame mismatch.

Today those distinctions are partly reconstructed later in `enforceLimitedReply()`, but not in a way that maps cleanly onto the failure-policy nodes.

## 3.6 Proactive semantics are correct in outcome but weak in naming

The user asks for:

- `proactive_authorized`: `drop_and_audit`

Current runtime outcome is already close:

- no user-visible fallback,
- no delivery commit,
- no send-side corruption.

But the router currently returns `SILENT_DROP` for several proactive nodes rather than a clearer audited-drop contract. The runtime also records some audit fields through `kernel_entry`, but that is not yet explicitly tied to the failure-policy decision.

## 4. Recommended Approach

## 4.1 Keep one failure-policy router, but make it limited-runtime aware

Recommended direction:

1. keep `resolveFailurePolicy()` as the canonical matrix owner,
2. minimally expand its input/output so it can express the limited runtime’s real nodes,
3. thread that decision into limited runtime call sites instead of encoding trigger-dependent behavior ad hoc.

This is better than:

### A. Leaving behavior scattered

Reject because:

- policy drift will continue,
- tests will prove local branches but not the actual Section 11 contract,
- future nodes will be added inconsistently.

### B. Building a full failure-orchestrator framework now

Reject because:

- too large for the current slice,
- would mix runtime refactoring with policy hardening,
- unnecessary before tool/media/public-life failures are broadened.

## 4.2 Recommended runtime semantics for this slice

### `user_message` / `direct_message`

Recommended effective contract:

- `recover_then_error` in product terms,
- implemented as:
  - safe-template fallback for S2-generation/validation failure when allowed,
  - structured error only when recovery/fallback is exhausted or precluded,
  - no ghost await contract or false send timestamp.

This is not a new strategy enum. It is the user-facing outcome composed from:

- `RETRY_LITE`
- `FALLBACK_SAFE_TEMPLATE`
- `ROLLBACK_AND_ERROR`
- `FAIL_FAST`

### `proactive_authorized`

Recommended effective contract:

- `drop_and_audit`

In enum terms, this should prefer:

- `DROP_AND_AUDIT` for planner/S2/delivery failures,
- with no user-visible fallback text,
- and explicit kernel-entry audit evidence.

This is clearer than the current mix of `SILENT_DROP` and local drop branches.

### S1 failure

Recommended limited-path interpretation:

1. if upstream S1 degraded into a usable output, continue and mark degraded,
2. if no usable interpretation exists, apply trigger-dependent failure policy,
3. do not let exhausted unrecoverable S1 failure silently pass as normal S2 behavior.

This keeps the user-requested “degrade gracefully” contract without losing failure-policy discipline.

### planner rejection/failure

Recommended split:

1. planner construction failure -> `PLANNER_FAILED`,
2. policy/allowlist rejection after planner output but before user-visible execution -> either:
   - keep as `PLANNER_FAILED` for V1 simplicity, or
   - introduce a future `PLANNER_REJECTED` node later.

For this slice, keep one node and document that proactive unsupported-act drops are planner-failure-class behavior.

### S2 invalid output

Recommended mapping:

- transport exception / no result -> `S2_TRANSPORT_FAILED`
- malformed/empty/degrade output -> `S2_CONSTRAINT_VIOLATION`
- validator failure / semantic risk block / content-frame mismatch -> `S2_CONSTRAINT_VIOLATION`

That is enough to align runtime behavior with the current Section 11 matrix without introducing extra node types yet.

## 5. Minimum Changes Needed

## 5.1 Expand the router decision shape slightly

Suggested additions to `FailurePolicyDecision`:

- `audit_reason: string | null`
- `allow_safe_template_fallback: boolean`
- `allow_graceful_degraded_continue: boolean`

Why:

- current booleans like `mark_degraded` are helpful but not specific enough,
- proactive `drop_and_audit` should leave an explicit reason surface,
- S1 degraded-continue should be expressible without pretending there was no failure state.

This should stay small. Do not build a generic workflow engine.

## 5.2 Tighten proactive strategy naming

For the limited path, update the router so proactive failures that matter to this slice resolve to `DROP_AND_AUDIT` rather than `SILENT_DROP` where audit evidence is expected.

Recommended nodes for proactive to prefer `DROP_AND_AUDIT`:

- `TIME_SYNC_FAILED`
- `PLANNER_FAILED`
- `S2_TRANSPORT_FAILED`
- `S2_CONSTRAINT_VIOLATION`
- `DELIVERY_COMMIT_FAILED`

`PRECHECK_FAILED` may remain `SILENT_DROP` if the audit surface is already recorded at entry-guard level, but the design should call that out explicitly.

## 5.3 Represent S1 degraded-continue explicitly

Minimal addition:

- allow the router to express a “continue with degraded S1” outcome when the upstream layer has already produced usable fallback interpretation.

Possible shape:

- new input: `degraded_output_available?: boolean`
- on S1 transport/schema failure:
  - if `degraded_output_available`, return a non-blocking degraded decision,
  - otherwise use the current retry/fail/drop path.

This is the smallest way to reconcile current product behavior with the stricter table.

## 5.4 Use the router in actual limited-path call sites

Minimum integration points:

1. S2 execution failure path in `src/server/behavior-kernel-limited-s2-execution.ts`
2. reply validation/rejection path in `src/server/behavior-kernel-limited-reply.ts`
3. proactive drop path in `src/server/engine.ts`
4. mirrored PG path in `src/storage/pg/clawti-engine.ts`
5. delivery commit failure handling where rollback semantics are surfaced

The goal is not to centralize every `try/catch` in this slice. The goal is to ensure the trigger-dependent outcome comes from one policy source.

## 5.5 Improve tests around real trigger-class behavior

Required test additions after implementation:

1. router tests for:
   - proactive `DROP_AND_AUDIT` on planner/S2/delivery nodes,
   - reactive fallback-vs-error semantics,
   - degraded S1 continue branch,
   - planner failure by trigger class.

2. integration tests proving:
   - reactive S2 invalid output still falls back safely,
   - proactive S2 invalid output drops and audits,
   - planner rejection for proactive does not emit reply or commit send-side state,
   - repeated/unrecoverable user-facing failure surfaces structured failure rather than fake success.

## 6. Mapping Current Code To The Spec

## 6.1 Already aligned enough

The current code already aligns with the spec on:

1. anti-ghost cleanup,
2. reactive safe fallback behavior,
3. proactive no-fallback drop behavior,
4. delivery-commit safety,
5. keeping internal validation/audit artifacts even when the user-visible send fails.

## 6.2 Partially aligned

Partially aligned areas:

1. `resolveFailurePolicy()` table itself,
2. planner failure semantics,
3. tool failure semantics,
4. trigger-dependent S2 behavior.

These exist, but are not yet the actual orchestrator authority.

## 6.3 Missing or weakly encoded

The main missing pieces are:

1. S1 degraded-continue semantics as an explicit policy outcome,
2. proactive `drop_and_audit` as the named dominant behavior,
3. mapping runtime S2 failure types to spec nodes,
4. consistent use of `resolveFailurePolicy()` in `engine.ts` and PG runtime.

## 7. Out Of Scope

This design does not attempt to:

1. rewrite the whole engine around a generic failure state machine,
2. broaden failure-policy integration across all legacy or non-limited routes,
3. solve full tool/media/public-life failure orchestration,
4. redesign S1 transport recovery internals,
5. change the ownership/invariant work that just landed,
6. add new public API error envelopes beyond what the current limited path already emits.

## 8. Decision Summary

Gap G should be closed by making `resolveFailurePolicy()` the real limited-path authority for trigger-dependent failure behavior rather than leaving those decisions split across S2 execution, reply enforcement, and engine branches.

Minimum hardening needed:

1. explicitly support degraded-but-usable S1 continuation,
2. treat proactive behavior as `drop_and_audit` rather than fake degraded fallback,
3. map runtime S2 invalid-output cases into policy nodes cleanly,
4. route reactive fallback/error behavior through the policy layer,
5. add tests that prove the runtime actually follows the matrix.

This keeps the slice small, aligns with Sections 11.7-11.10, and avoids a larger orchestration rewrite.

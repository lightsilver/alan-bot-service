# Architecture Decision: Canonical Production Behavior Path

Date: 2026-03-31
Status: PROPOSED (requires product owner confirmation)

## Context

The system currently has two divergent runtime paths:

| Mode | Entry mode | Config value | What runs |
|------|-----------|--------------|-----------|
| `Full(primary)` | `full` | `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=primary` | Legacy Pipeline.run only. No planner, no structured S2 blueprint, no spec-aligned kernel lifecycle. Partial post-reply state via public-life bridge. |
| `Limited(canary)` | `limited` | `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=canary` | Legacy Pipeline.run PLUS limited kernel: event processor, time sync, planner, limited S2, state settlement, public life bridge. |

The repo-shipped `.env.local` and `.env.server` both set `primary`.

The behavior engine dev spec describes ONE unified pipeline that matches `canary`, not `primary`.

## Decision

**Recommended path: Keep `primary` as the production mode. Incrementally upgrade it with PG adapter parity and selective kernel features.**

### Rationale

1. **`primary` is already shipping.** Switching to `canary` is a full product behavior change that requires extensive QA. The limited S2 path produces structurally different replies (planner-constrained) that may not match current product expectations.

2. **`canary` replaces the S2 reply entirely.** When `canary` runs, the limited S2 execution produces a completely different reply than the legacy Pipeline.run S2 call. This is not a transparent upgrade — it changes the core product output.

3. **Incremental convergence is safer.** The v4 audit shows that the request-runtime layer (dials, effective_level, warmth_boosted) and S1 output layer are already healthy in `primary`. The gap is in behavior-state prompt consumption and state settlement. These can be added incrementally.

4. **PG adapter parity is achievable without switching modes.** Adding `buildFullPathContextSnapshot` + `buildBehaviorRuntimePromptContext` to `clawti-engine.ts` gives `primary` the behavior-state prompt supplement without touching the core reply generation path.

### What This Decision Means

- `primary` remains the production mode
- PG adapter parity (Task 1.1) proceeds immediately
- The gated `behaviorRuntimeContext` L3 supplement gives `primary` access to behavior-state variables in S2 prompt
- State settlement can be added to `primary` incrementally (event processor + time sync as a post-reply hook, similar to public-life bridge)
- `canary` remains available for testing and future promotion when the planner/limited-S2 quality is verified

### What This Decision Does NOT Mean

- It does NOT mean `canary` is wrong or should be removed
- It does NOT mean the spec is being abandoned — `primary` should converge toward spec over time
- It does NOT block switching to `canary` later if product quality is verified

## Follow-Up Work

1. **Immediate**: PG adapter parity (Phase 1.1 of bugfix plan)
2. **Short-term**: Add post-reply state settlement to `primary` path (event processor + time sync + threshold refresh)
3. **Medium-term**: Evaluate whether `primary` should adopt planner-gated constraints for specific act types
4. **Long-term**: Converge `primary` and `canary` into one path, or promote `canary` after quality verification

## Open Question for Product Owner

If the limited S2 reply quality has already been validated as production-ready, this decision should be reversed to promote `canary`. The recommendation above assumes it has NOT been fully validated.

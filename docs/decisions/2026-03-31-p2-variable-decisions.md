# P2 Variable Decisions

Date: 2026-03-31

## 1. cognitive_modifiers[*]: Prompt-visible prose, not first-class structured inputs (P2)

**Decision**: Accept the current implementation: `cognitive_modifiers` are now prompt-visible in gated `behaviorRuntimeContext` prose, but they are still not first-class structured planner / S1 inputs.

**Rationale**: time-sync already treats them as real state, and the full-path formatter now exposes them as lightweight prose. That is enough for this phase. Any deeper semantic consumer remains a future product decision.

## 2. trigger_protest / trigger_closure: Demote to audit-only (P2)

**Decision**: Keep the computation (it's cheap) but explicitly document they have no planner act-rule consumer.

**Rationale**: `trigger_initiative` and `trigger_repair` are fully consumed by planner rules. `trigger_protest` and `trigger_closure` are computed by `threshold-overrides.ts` but no matching planner rule reads them. Adding planner rules is a feature expansion, not a bug fix.

**Action**: Add deprecation comments in `threshold-overrides.ts`.

## 3. personality_profile dead fields: Deprecate in schema (P2)

**Decision**: Add `@deprecated` JSDoc to `initiative`, `attachment_need`, `conflict_reactivity` in `RuntimeState`. Do NOT remove from schema (avoids PG migration).

**Rationale**: These fields are compiled from character data but have zero runtime consumers. The schema is correct per spec, but the implementation hasn't caught up. Removing them would require a state migration; deprecating is safer.

## 4. Spec gaps (tool/media/plaza): Track only (P2 — no code change)

Documented in `docs/plans/2026-03-31-spec-gap-tracking.md`.

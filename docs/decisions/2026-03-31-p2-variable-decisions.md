# P2 Variable Decisions

Date: 2026-03-31

## 1. cognitive_modifiers[*]: Remain state-only (P2 — no code change)

**Decision**: Keep as state-only. Do NOT feed into reply grounding in this phase.

**Rationale**: cognitive_modifiers are real state — time-sync decays them and adds `feeling_ignored` on breach. But making them reply-grounded requires a product design decision about what behavior they should actually produce. That's a feature decision, not a bug fix.

**Future**: If/when the product wants cognitive modifiers to shape replies (e.g., "honeymoon_phase → warmer tone"), add them to `buildBehaviorRuntimePromptContext` at that time.

## 2. trigger_protest / trigger_closure: Demote to audit-only (P2)

**Decision**: Keep the computation (it's cheap) but explicitly document they have no planner act-rule consumer.

**Rationale**: `trigger_initiative` and `trigger_repair` are fully consumed by planner rules. `trigger_protest` and `trigger_closure` are computed by `threshold-overrides.ts` but no matching planner rule reads them. Adding planner rules is a feature expansion, not a bug fix.

**Action**: Add deprecation comments in `threshold-overrides.ts`.

## 3. personality_profile dead fields: Deprecate in schema (P2)

**Decision**: Add `@deprecated` JSDoc to `initiative`, `attachment_need`, `conflict_reactivity` in `RuntimeState`. Do NOT remove from schema (avoids PG migration).

**Rationale**: These fields are compiled from character data but have zero runtime consumers. The schema is correct per spec, but the implementation hasn't caught up. Removing them would require a state migration; deprecating is safer.

## 4. Spec gaps (tool/media/plaza): Track only (P2 — no code change)

Documented in `docs/plans/2026-03-31-spec-gap-tracking.md`.

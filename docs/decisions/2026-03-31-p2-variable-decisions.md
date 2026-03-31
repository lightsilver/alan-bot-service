# P2 Variable Decisions

Date: 2026-03-31

## 1. cognitive_modifiers[*]: Now prompt-visible (STALE — superseded by code)

**Original decision**: Keep as state-only. Do NOT feed into reply grounding.

**Current code reality**: Another agent has already added `cognitive_modifiers` to `buildBehaviorRuntimePromptContext` in `full-path-context.ts:103,180`. They are now rendered as prose (e.g., "Cognitive modifiers: honeymoon_phase(65), feeling_ignored(40)") when the gate is enabled.

**Updated status**: cognitive_modifiers are now prompt-visible, not state-only. The original decision is superseded by implementation.

## 2. trigger_protest / trigger_closure: Demote to audit-only (P2)

**Decision**: Keep the computation (it's cheap) but explicitly document they have no planner act-rule consumer.

**Rationale**: `trigger_initiative` and `trigger_repair` are fully consumed by planner rules. `trigger_protest` and `trigger_closure` are computed by `threshold-overrides.ts` but no matching planner rule reads them. Adding planner rules is a feature expansion, not a bug fix.

**Action**: Add deprecation comments in `threshold-overrides.ts`.

## 3. personality_profile dead fields: Deprecate in schema (P2)

**Decision**: Add `@deprecated` JSDoc to `initiative`, `attachment_need`, `conflict_reactivity` in `RuntimeState`. Do NOT remove from schema (avoids PG migration).

**Rationale**: These fields are compiled from character data but have zero runtime consumers. The schema is correct per spec, but the implementation hasn't caught up. Removing them would require a state migration; deprecating is safer.

## 4. Spec gaps (tool/media/plaza): Track only (P2 — no code change)

Documented in `docs/plans/2026-03-31-spec-gap-tracking.md`.

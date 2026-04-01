# Remaining 11 Fields → LIVE Wiring Plan

Created: 2026-04-01 | Goal: 51/51 LIVE with verified TRACE

## Context

The v4 audit (2026-03-31) identified 51 behavior fields. As of 2026-04-01, ~40 are confirmed LIVE. These 11 remain DEAD, PARTIAL, or AUDIT-ONLY. Each needs a real consumer in read/calculation/prompt/write.

## The 11 Fields

### Tier 1 — Wire into full-path prompt context (~0.5 day)

These fields are computed/stored but never injected into the prompt or planner. Fix: add them to `buildBehaviorRuntimePromptContext()` in `src/coordinator/full-path-context.ts`.

| # | Field | Current Status | What to do | File |
|---|-------|---------------|------------|------|
| 1 | `personality_profile.inhibition` | Dispatch only | Add to prompt context: "Character has high/low inhibition — {behavior hint}" when value is notably high (>65) or low (<35). Affects how freely the character speaks. | `src/coordinator/full-path-context.ts` |
| 2 | `personality_profile.boundary_sensitivity` | Dispatch only | Add to prompt context: "Character is boundary-sensitive — avoids pushing past comfort zones" or "Character has low boundary sensitivity — tends to push conversations forward boldly". | `src/coordinator/full-path-context.ts` |
| 3 | `personality_profile.initiative` | Computed, never read | Add to prompt context: "Character is proactive/reactive in conversations" when notably high/low. Should influence whether character introduces new topics or follows the user's lead. | `src/coordinator/full-path-context.ts` |
| 4 | `personality_profile.attachment_need` | Computed, never read | Add to prompt context: "Character has high attachment need — seeks reassurance and closeness" or low → "Character is emotionally independent". Influences tone of follow-ups. | `src/coordinator/full-path-context.ts` |
| 5 | `personality_profile.conflict_reactivity` | Computed, never read | Add to prompt context: "Character is conflict-averse — deflects tension gently" or high → "Character can push back when disagreed with". Influences response to user pushback. | `src/coordinator/full-path-context.ts` |

Implementation pattern for all 5:
```typescript
// In buildBehaviorRuntimePromptContext(), after existing expressivity check:
if (pp.inhibition <= 35) {
  lines.push(locale === 'zh'
    ? '- 性格外放直率，表达不受拘束'
    : '- Personality is uninhibited and direct');
} else if (pp.inhibition >= 65) {
  lines.push(locale === 'zh'
    ? '- 性格内敛含蓄，表达留有余地'
    : '- Personality is reserved, leaves room in expression');
}
// Same pattern for boundary_sensitivity, initiative, attachment_need, conflict_reactivity
```

### Tier 2 — Add planner act-rules (~0.5 day)

These fields are computed by threshold-overrides but no planner rule consumes them.

| # | Field | Current Status | What to do | File |
|---|-------|---------------|------------|------|
| 6 | `threshold_overrides.trigger_protest` | Audit-only (code comment confirms) | Add planner act-rule: when `trigger_protest` fires AND `rupture_load > 0.4`, planner should set turn_goal to "address the tension" or "acknowledge discomfort". This is the "character pushes back when something feels wrong" behavior. | `src/behavior/planner/index.ts` |
| 7 | `threshold_overrides.trigger_closure` | Audit-only (code comment confirms) | Add planner act-rule: when `trigger_closure` fires AND `familiarity_score > 0.6`, planner should set turn_goal to "bring the conversation to a natural pause" or "suggest taking a break". This is the "character knows when to wind down" behavior. | `src/behavior/planner/index.ts` |

Implementation: add to the existing `resolveActRules()` function alongside existing `trigger_initiative` and `trigger_repair` rules. Remove the `// audit-only` comments.

### Tier 3 — Decide: consume or remove (~0.5 day)

These fields need a product decision. If kept, wire them. If not needed, remove to reduce dead weight.

| # | Field | Current Status | Option A: Wire | Option B: Remove |
|---|-------|---------------|----------------|-----------------|
| 8 | `xp` | DEAD (never read) | Add as a gating factor: "character has high XP with this user, unlock deeper conversation topics" in prompt context. Or use as a multiplier for relationship progress. | Remove from request overlay, card mapper, and transport. Stop paying the DB read cost. |
| 9 | `card_data.behavior_profile` | DEAD (stored, never read) | Feed into personality-mapper as an initialization seed when personality_profile fields are empty. | Remove from card import output. |
| 10 | `relationship_profile.power_dynamic` | DEAD (read-only invariant, blocked) | Remove the invariant block. Add to planner: when power_dynamic is notably asymmetric, adjust turn_goal tone (dominant character leads, submissive character defers). | Remove field from schema and ownership rules. |
| 11 | `cognitive_modifiers[*]` | State-only, not reply-grounded | Feed active modifiers into prompt context: "Character is currently affected by: {modifier list}". E.g., "heightened alertness after a tense exchange" should influence reply tone. | Keep as state-only for future use. Document explicitly as "state-only, not reply-grounded". |

## Verification Checklist

For each field, LIVE status requires ALL of:
- [ ] Value is computed/loaded from a real source (card, state, or calculation)
- [ ] Value is READ in prompt construction, planner logic, or decision gate
- [ ] The read CHANGES behavior (not just serialized into a snapshot)
- [ ] A grep trace can show: source → consumer → behavioral effect

## Priority Order

```
Tier 1 (prompt context, 5 fields) — immediate, mechanical, low risk
Tier 2 (planner rules, 2 fields) — medium, needs behavioral design
Tier 3 (decide + wire/remove, 4 fields) — needs product decision first
```

Tier 1 alone brings the count from ~40 to ~45/51. Tiers 1+2 = ~47/51. All three = 51/51.

## Files to Modify

| File | Changes |
|------|---------|
| `src/coordinator/full-path-context.ts` | Add 5 personality field prompt injections (Tier 1) |
| `src/behavior/planner/index.ts` | Add trigger_protest + trigger_closure act-rules (Tier 2) |
| `src/behavior/state/threshold-overrides.ts` | Remove "audit-only" comments (Tier 2) |
| `src/coordinator/__tests__/full-path-context.test.ts` | Add test cases for new prompt lines |
| `src/behavior/planner/__tests__/` | Add test cases for new act-rules |
| Various (Tier 3) | Depends on product decision per field |

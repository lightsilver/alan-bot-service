# Reassurance Request vs Repair Acknowledgement Boundary Design

## Purpose

Stabilize the decision boundary between `reassurance_request` and `repair_acknowledgement` on the limited `user_message` path.

This slice is about routing quality, not new act coverage.

## Scope

In scope:

- planner decision enrichment between `reassurance_request` and `repair_acknowledgement`
- focused regression coverage for overlapping reassurance/repair cases
- runtime audit verification for the enriched routing

Out of scope:

- new act types
- limited reply fallback copy changes
- broader explainability taxonomy changes

## Problem

The current planner still allows some overlap between:

- `repair_acknowledgement`
- `reassurance_request`

Those acts should remain distinct:

- `repair_acknowledgement`: relational injury is visible and the turn carries a repair or recovery function
- `reassurance_request`: the relationship is not clearly in repair, but the speaker seeks steadiness or confirmation

If the boundary is too loose:

- mild reassurance-seeking can feel over-dramatized as repair
- genuine repair can get flattened into ordinary reassurance

## Recommendation

Keep `repair_acknowledgement` higher priority, but make its non-explicit routes require clearer repair semantics.

Pragmatically:

- explicit marked-hurt and delayed-repair cases should stay on repair
- recovery-delta repair should still stay on repair
- but high-trust / mild-safety-improvement alone should not automatically become repair if there is no visible hurt or repair shape

## Design

### Repair Acknowledgement

Keep it for:

- `stance === accept_repair_but_mark_hurt`
- `interaction_read === delayed_repair`
- strong repair deltas with visible rupture recovery
- stronger recovery windows where hurt or repair context is still present

Tighten the softer high-trust route so it does not fire for plain reassurance-seeking turns that merely have positive trust.

### Reassurance Request

Keep it for:

- soft-approach stance
- visible anxiety / steadiness-seeking
- positive trust / engagement
- no stronger repair signature

This should make reassurance the fallback for “I just need a little steadiness” when there is no real repair context.

## Testing

Required coverage:

- planner routes mild reassurance-seeking with trust to `reassurance_request`
- planner preserves true repair cases on `repair_acknowledgement`
- limited-entry surfaces the same routing
- runtime wiring surfaces the same kernel-entry act/rule

# Emotional Bid vs Reassurance Request Boundary Design

## Purpose

Stabilize the decision boundary between `emotional_bid` and `reassurance_request` on the limited `user_message` path.

The goal is not to add new act coverage. The goal is to improve routing quality so reassurance-seeking turns do not get flattened into generic emotional presence.

## Scope

In scope:

- planner decision enrichment between `emotional_bid` and `reassurance_request`
- focused regression coverage for overlapping signal cases
- runtime audit verification for the enriched routing

Out of scope:

- new act coverage
- limited reply fallback changes unless strictly required
- broader explainability taxonomy changes

## Problem

Current mainline now has both:

- `emotional_bid`
- `reassurance_request`

But the boundary is still shallow. A turn can carry:

- clear emotional presence
- some visible anxiety
- positive trust / engagement

and still be routed to `emotional_bid` if the emotional-presence rule fires first.

That degrades relational accuracy because:

- `emotional_bid` should mean “I want you to know this landed”
- `reassurance_request` should mean “I need a little steadiness from you”

Those are close, but not the same.

## Recommendation

Keep rule ordering stable enough for the existing hierarchy, but enrich the rule conditions so `emotional_bid` does not consume turns with explicit reassurance-seeking markers.

Pragmatically:

- `reassurance_request` should win when anxiety is materially present and trust is still positive
- `emotional_bid` should remain for emotionally present turns that are not explicitly looking for steadiness

## Design

### Emotional Bid

Keep it for:

- higher significance
- visible emotional presence
- no repair / withdrawal
- low or moderate anxiety only

Add a negative condition so it does not fire when reassurance-seeking anxiety is already clearly visible.

### Reassurance Request

Keep it for:

- higher significance
- soft-approach stance
- no repair / withdrawal
- visible anxiety
- still-positive trust / engagement

This should allow reassurance to absorb mixed turns that are currently emotionally warm enough to trip `emotional_bid`, but whose real function is seeking steadiness.

## Testing

Required regression coverage:

- planner chooses `reassurance_request` when a turn carries both emotional presence and visible reassurance-seeking anxiety
- planner keeps `emotional_bid` when anxiety is not high enough to imply reassurance-seeking
- limited-entry surfaces the enriched rule id
- runtime wiring surfaces the enriched kernel-entry audit path

# Closure vs Low-Pressure Boundary Design

## Purpose

Tighten the planner boundary between `closure` and `low_pressure_checkin` so ordinary soft contact is not prematurely flattened into calm closure.

This slice does not add new act coverage. It only improves decision quality.

## Scope

In scope:

- planner boundary refinement between `closure` and `low_pressure_checkin`
- focused regression coverage for ambiguous soft-contact cases
- runtime audit verification for the enriched routing

Out of scope:

- new act types
- fallback copy changes
- broader explainability changes

## Problem

`closure` now exists and is intentionally narrow, but its current routing still depends on a small set of low-signal conditions. That makes it too easy for borderline soft-contact turns to drift into closure when they should preserve a light open rhythm.

For long-term companionship quality, ambiguous soft contact should default toward continuity rather than premature settling.

## Recommendation

Make `closure` require a clearer settling shape and let ambiguous cases fall through to `low_pressure_checkin`.

This means:

- `closure` should only win when the turn is recognizably self-contained
- low-significance alone is not enough
- if the turn still carries even a little live connection energy, keep it on `low_pressure_checkin`

## Design

Keep `closure` on the limited `user_message` path, but enrich its rule so it only fires when all of these are true:

- `interaction_read === neutral_reply`
- low significance
- low warmth
- low engagement
- low arousal
- no reassurance-seeking anxiety
- no signs of live reciprocal or user-return warmth

Everything else should remain `low_pressure_checkin`.

## Testing

Required coverage:

- planner keeps ambiguous calm soft-contact on `low_pressure_checkin`
- limited-entry keeps the same case on `low_pressure_checkin`
- runtime wiring shows the same kernel-entry act

No fallback changes should be needed for this slice.

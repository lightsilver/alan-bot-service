# Closure Design

## Purpose

Add a narrow `closure` act to the limited `user_message` path so turns that are better handled as calm conversational settling do not keep being routed into `low_pressure_checkin`.

This slice is intentionally conservative and sits below the existing emotionally heavier or more relationship-specific paths.

## Scope

In scope:

- limited `user_message` planner act coverage for `closure`
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited reply, limited entry, and runtime wiring

Out of scope:

- `direct_message`
- broad closure taxonomy
- strong disappointment or cold shutdown handling
- route framework changes

## Priority Position

`closure` should rank below:

- `retelling_update`
- `repair_acknowledgement`
- `withdrawal_marker`
- `reassurance_request`
- `emotional_bid`

It should only catch calm soft-approach turns that do not merit opening a loop.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- `behavior_hint.stance === soft_approach`
- no pending retelling hook
- not a repair window
- not withdrawal pressure
- not reassurance-seeking
- not emotional-presence bid
- low-significance or low-energy settling shape:
  - significance low enough to avoid opening a new loop
  - warmth and engagement modest
  - arousal low
  - no visible repair/boundary pressure

This should be narrower than `low_pressure_checkin`. If the turn still feels like it wants to keep connection lightly open, it should remain `low_pressure_checkin`; if it feels naturally self-contained, it may route to `closure`.

## Planner Contract

`closure` should stay tight:

- `reply_length: micro` or `short`
- `delivery_style: single`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Content intent:

- briefly acknowledge the moment
- gently settle the exchange
- avoid cold withdrawal, accusation, or renewed invitation

## Limited Reply Fallback

Add a minimal safe fallback template per language.

The fallback should feel like:

- calm settling
- not pressure
- not dependency seeking
- not cold hard-close withdrawal

## Explainability

Keep explainability minimal:

- one new rule id
- one `closure` reason family value
- one short decision summary
- `limited_stability_band` can remain `warming`

## Tests

Required red-green coverage:

- planner resolves `closure` for a qualifying `user_message`
- planner does not steal emotional/reassurance/repair/withdrawal/retelling paths
- limited reply can safely fall back for `closure`
- limited entry and runtime wiring surface the new act and audit fields

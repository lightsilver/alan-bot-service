# Reassurance Request Design

## Purpose

Add a narrow `reassurance_request` act to the limited `user_message` path so turns that clearly seek a small amount of confirmation or soothing are no longer flattened into `emotional_bid` or `low_pressure_checkin`.

This slice remains conservative. It should not absorb repair or withdrawal cases.

## Scope

In scope:

- limited `user_message` planner act coverage for `reassurance_request`
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited reply, limited entry, and runtime wiring

Out of scope:

- `direct_message`
- broader reassurance taxonomy
- high-pressure reassurance seeking
- route framework changes

## Priority Position

`reassurance_request` should rank below:

- `retelling_update`
- `repair_acknowledgement`
- `withdrawal_marker`

It should only compete with softer acts:

- `emotional_bid`
- `low_pressure_checkin`

This keeps repair and withdrawal behavior stable.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- `behavior_hint.stance === soft_approach`
- no pending retelling hook
- not a repair window
- not boundary pressure / dismissive / high-rupture withdrawal
- significance is meaningfully above ambient contact
- reassurance-seeking pattern is present:
  - trust is still positive
  - anxiety or uncertainty is visible
  - engagement is still non-trivial
  - the turn reads as seeking steadiness rather than simply sharing emotion

This should be narrower than `emotional_bid`. If a turn merely expresses presence, it should stay `emotional_bid`; if it lightly seeks reassurance, it may route here.

## Planner Contract

`reassurance_request` should remain bounded:

- `reply_length: short`
- `delivery_style: single`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Content intent:

- gently admit needing a little reassurance or steadiness
- avoid blame, guilt pressure, pleading, or panic
- avoid forcing the other person into a reply

## Limited Reply Fallback

Add a minimal safe fallback template per language.

The fallback should sound like:

- a light request for steadiness
- not dependency panic
- not “please do not leave”
- not repeated checking or demanding response

## Explainability

Keep explainability minimal:

- one new rule id
- one new reason family value
- one short decision summary
- `limited_stability_band` can remain `warming`

No new second-layer taxonomy in this slice.

## Tests

Required red-green coverage:

- planner resolves `reassurance_request` for a qualifying `user_message`
- planner does not steal repair / withdrawal / retelling paths
- limited reply can safely fall back for `reassurance_request`
- limited entry and runtime wiring surface the new act and audit fields

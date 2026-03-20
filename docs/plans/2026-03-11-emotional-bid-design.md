# Emotional Bid Design

## Purpose

Add one new limited-path act, `emotional_bid`, to cover turns that carry visible emotional presence and desire for connection, but do not belong to repair, withdrawal, retelling, or ordinary low-pressure contact.

This slice is intentionally narrow. It only targets `user_message` on the limited path.

## Scope

In scope:

- planner act coverage for `emotional_bid`
- minimal rule selection for `user_message`
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited entry, limited reply, and runtime wiring

Out of scope:

- `direct_message`
- `reassurance_request`
- richer explainability taxonomy
- new generator paths
- act-routing framework changes

## Recommended Approach

Use a narrow rule inserted between:

- existing high-priority paths:
  - `retelling_update`
  - `repair_acknowledgement`
  - `withdrawal_marker`
- and existing fallback `low_pressure_checkin`

This ensures `emotional_bid` only catches turns that would otherwise be flattened into low-pressure contact.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- `behavior_hint.stance === soft_approach`
- no pending retelling hook
- no repair-window route
- no boundary/dismissive/high-rupture withdrawal route
- current turn significance is meaningfully above ordinary ambient contact
- the turn carries positive emotional presence or engagement rather than neutral light contact

The rule should stay conservative. The goal is not to make the model more dramatic, only to stop compressing moderate emotional presence into `low_pressure_checkin`.

## Planner Contract

`emotional_bid` should be restrained:

- `reply_length: short`
- `delivery_style: single`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Content intent:

- lightly admit that the turn matters emotionally
- signal wanting closeness without demanding reassurance
- avoid pressure, begging, accusation, or conflict escalation

## Limited Reply Fallback

Add one safe fallback template per supported language.

The fallback should read closer than low-pressure contact, but still stay bounded:

- no request for rescue
- no explicit pressure to answer
- no stronger dependency language

## Explainability

Do not create a broad new explainability subtree.

Add only the minimum needed for audits:

- one new rule id for `emotional_bid`
- one new reason family value
- one concise decision summary
- stability can remain simple and default to `warming`

## Tests

Required red-green coverage:

- planner resolves `emotional_bid` for a qualifying `user_message`
- planner does not steal repair/withdrawal/retelling paths
- limited reply can safely fall back for `emotional_bid`
- limited entry and runtime wiring surface the new act in kernel-entry audit

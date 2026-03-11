# Protest Bid Design

## Purpose

Add a narrow `protest_bid` act to the limited `user_message` path so turns where the user pushes back or expresses relational protest without fully withdrawing do not get flattened into `emotional_bid`, `repair_bid`, or `withdrawal_marker`.

This slice is intentionally conservative. It covers bounded protest only, not escalation, accusation, or confrontation.

## Why This Next

Current implemented limited-path coverage already handles:

- `low_pressure_checkin`
- `emotional_bid`
- `task_confirmation`
- `open_question`
- `reassurance_request`
- `closure`
- `repair_bid`
- `repair_acknowledgement`
- `withdrawal_marker`
- `retelling_update`

Remaining spec-listed behavior acts not yet implemented on this path are:

- `protest_bid`

`protest_bid` is the last remaining V1 act because:

- it is already part of the V1 act contract in the main spec
- it fills the last meaningful gap between repair-reaching and withdrawal
- it is the most delicate act in the V1 set and therefore should be implemented last, with the narrowest and safest first cut

## Scope

In scope:

- limited `user_message` planner act coverage for `protest_bid`
- one minimal upstream intent signal needed to separate bounded protest from repair-reaching and withdrawal
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited entry, limited reply, and runtime wiring

Out of scope:

- proactive or `direct_message` support
- protest escalation ladders
- richer confrontation states
- accusation / demand / punishment behavior
- multi-turn protest loops
- tool orchestration or a second generator

## Priority Position

`protest_bid` should rank below:

- `retelling_update`
- `repair_acknowledgement`
- `withdrawal_marker`

It should rank above:

- `repair_bid`
- `emotional_bid`
- `task_confirmation`
- `open_question`
- `reassurance_request`
- `closure`
- `low_pressure_checkin`

This ordering preserves the intended distinction:

- `repair_acknowledgement`: the user gave an explanation or repair-shaped response and Alan receives it
- `withdrawal_marker`: the relationship is pulling shut and Alan should close down emotionally
- `protest_bid`: the user is pushing back or marking hurt / dissatisfaction, but has not fully withdrawn and should not yet be treated as a full shutdown
- `repair_bid`: the user is already trying to mend or reconnect

It must not steal explicit repair-receiving cases that belong on `repair_acknowledgement`, and it must not outrank withdrawal protection when rupture or boundary pressure has already crossed the withdrawal line.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- no pending retelling hook
- not an explicit `repair_acknowledgement` route
- not a withdrawal route
- a new narrow intent signal showing the turn is expressing bounded protest rather than repair-reaching
- enough visible friction or hurt to be more than ordinary emotional presence

Recommended minimal signal:

- `protest_bid_intent: boolean`

That signal should only be true for turns shaped like:

- expressing dissatisfaction or hurt with some relational pushback
- lightly marking “this did not sit right with me”
- protesting distance / hurt / strain without fully closing down
- staying in contact while resisting, instead of trying to mend

That signal should stay false for:

- direct attempts to soften and reconnect (`repair_bid`)
- delayed explanation / apology receipt (`repair_acknowledgement`)
- high-boundary or high-rupture shutdown (`withdrawal_marker`)
- plain emotional openness without pushback
- mild reassurance-seeking

Recommended planner-side conditions:

- `protest_bid_intent === true`
- `trigger === user_message`
- some visible friction remains:
  - non-zero hurt / boundary / dissatisfaction shape
  - not fully calm soft contact
- but still below withdrawal:
  - no explicit dismissive / hard boundary shutdown route
  - not already in high accumulated rupture withdrawal state
  - not strong enough to justify hard-close
- and not repair-reaching:
  - `repair_bid_intent !== true`
  - not delayed-repair / explanation-receiving shape

The first cut should stay narrow and restrained. It should only catch “protest without departure,” not any sharper confrontation.

## Planner Contract

`protest_bid` should be restrained and self-limiting:

- `reply_length: short`
- `delivery_style: single` or `short_split`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Recommended first cut:

- `reply_length: short`
- `delivery_style: single`

Content intent:

- lightly mark that something did not land well
- preserve contact without inviting a fight
- avoid accusation, blame, score-settling, or demands
- avoid making the user carry a repair burden in the same turn
- avoid sounding like full withdrawal

The first version should keep `tool_orchestration_blueprint.tool_needed = false`.

## Await Contract

First version should be fully non-pressuring:

- `expects_reply: false`
- `kind: protest_bid`
- `urgency: 0`
- `response_weight: 0`

This keeps `protest_bid` aligned with the approved “express bounded dissatisfaction without continuing to pull” semantics. If a richer protest-await shape is ever needed later, it should be added as a separate enhancement, not folded into this first cut.

## Limited Reply Fallback

Add one minimal safe fallback template per language.

The fallback should feel like:

- bounded protest
- mildly hurt or dissatisfied
- still controlled
- not accusatory
- not pleading
- not a question
- not a hard-close shutdown

Target feeling examples:

- zh: softly but clearly marking that it did not feel good
- en: a small protest that stays contained
- ja: a quiet expression that it did not sit right

## Explainability

Keep explainability minimal:

- one new rule id
- one `protest_bid` reason-family value
- one short decision summary
- `limited_stability_band` can remain `warming` in the first version
- one new decision-basis flag for bounded protest intent

Recommended explainability additions:

- `rule_id: protest_bid_signal`
- `reason_family: protest_bid`
- decision summary shaped like:
  - the turn is expressing relational pushback or dissatisfaction
  - it remains below full withdrawal
  - it is not yet repair-reaching
  - so the kernel gives a bounded protest response without escalating or reopening conflict

Decision-basis support should reuse existing withdrawal / repair fields and add only:

- `protest_bid_intent: boolean`

## Tests

Required red-green coverage:

- planner resolves `protest_bid` for a qualifying `user_message`
- planner keeps repair-reaching turns on `repair_bid`
- planner keeps stronger shutdown turns on `withdrawal_marker`
- planner keeps explicit explanation-receiving cases on `repair_acknowledgement`
- limited reply can safely fall back for `protest_bid`
- limited entry and runtime wiring surface the new act and audit fields
- await contract stays non-pressuring (`expects_reply: false`)

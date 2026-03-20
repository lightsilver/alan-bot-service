# Repair Bid Design

## Purpose

Add a narrow `repair_bid` act to the limited `user_message` path so turns where the user is actively trying to mend or reconnect do not get flattened into generic `low_pressure_checkin`, `emotional_bid`, or `reassurance_request`.

This slice stays narrower than a full repair-system redesign. It only adds the minimum act coverage needed to distinguish active repair-reaching from the already-implemented `repair_acknowledgement` path.

## Why This Next

Current implemented limited-path coverage already handles:

- `low_pressure_checkin`
- `emotional_bid`
- `task_confirmation`
- `open_question`
- `reassurance_request`
- `closure`
- `repair_acknowledgement`
- `withdrawal_marker`
- `retelling_update`

Remaining spec-listed behavior acts not yet implemented on this path are:

- `repair_bid`
- `protest_bid`

`repair_bid` is the natural next step because:

- it is already part of the V1 act contract in the main spec
- it extends the existing repair family without adding protest / escalation semantics
- it closes a real routing gap between “Alan receives repair” (`repair_acknowledgement`) and “Alan actively reaches to repair” (`repair_bid`)
- it can still be implemented with one narrow new intent signal plus the existing repair-window signals

## Scope

In scope:

- limited `user_message` planner act coverage for `repair_bid`
- one minimal upstream intent signal needed to separate active repair-reaching from ordinary soft contact
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited entry, limited reply, and runtime wiring

Out of scope:

- proactive or `direct_message` support
- broad repair-state redesign
- protest / confrontation behavior
- richer multi-turn repair lifecycle management
- tool orchestration or a second generator

## Priority Position

`repair_bid` should rank below:

- `retelling_update`
- `repair_acknowledgement`
- `withdrawal_marker`

It should rank above:

- `emotional_bid`
- `task_confirmation`
- `open_question`
- `reassurance_request`
- `closure`
- `low_pressure_checkin`

This ordering preserves the intended distinction:

- `repair_acknowledgement`: the user gave an explanation or repair-shaped response and Alan is receiving it
- `repair_bid`: the user is actively trying to mend, soften, or reconnect, and Alan should answer with a small repair-reaching move rather than only acknowledging receipt

It must not steal explicit delayed-repair / explanation-receiving cases that belong on `repair_acknowledgement`, and it must not outrank withdrawal protection when boundary or rupture pressure is already too high.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- no pending retelling hook
- not a withdrawal route
- not an explicit `repair_acknowledgement` route
- existing repair-window semantics are present
- a new narrow intent signal showing the turn is actively trying to mend or reconnect rather than only explain

Recommended minimal signal:

- `repair_bid_intent: boolean`

That signal should only be true for turns shaped like:

- explicit attempts to soften the relationship
- active bids to reconnect after strain
- direct moves toward “let me make this gentler / better / closer again”
- low-escalation repair-reaching rather than mere apology receipt or factual explanation

The first cut should stay conservative. It should not fire for:

- plain delayed explanation / apology receipt cases that already fit `repair_acknowledgement`
- mild steadiness-seeking without visible repair intent
- ordinary emotional openness without mending intent
- practical task agreement
- open-ended follow-up curiosity

Recommended planner-side conditions:

- `repair_bid_intent === true`
- some existing repair-window support remains visible from current repair signals:
  - `stance === soft_approach` or another non-withdrawing stance
  - visible repair / recovery context in current deltas or state
  - no strong withdrawal pressure
- and at least one guard that keeps it out of `repair_acknowledgement`:
  - not `interaction_read === delayed_repair`
  - not the strongest “accept explanation but still hurt” receive-only shape

## Planner Contract

`repair_bid` should stay restrained but slightly more relationally active than `repair_acknowledgement`:

- `reply_length: short`
- `delivery_style: short_split`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Content intent:

- make one small repair-reaching move
- lightly signal willingness to soften or reconnect
- avoid sounding like full absolution
- avoid accusation, protest, or emotional pressure
- avoid turning the move into interrogation

The first version should keep `tool_orchestration_blueprint.tool_needed = false`.

## Await Contract

Unlike `repair_acknowledgement`, `repair_bid` still meaningfully opens a small relational wait, but the first version should keep it light.

Recommended first cut:

- `expects_reply: true`
- `kind: repair_bid`
- `urgency: 1`
- `response_weight: 0.2`

This keeps the act aligned with the spec-listed await vocabulary without creating a high-pressure dependency loop. The contract should stay lighter than an open question and clearly lighter than any future protest-oriented wait.

## Limited Reply Fallback

Add one minimal safe fallback template per language.

The fallback should feel like:

- a small repair-reaching move
- relationally warmer than `repair_acknowledgement`
- not pleading
- not accusatory
- not reopening conflict
- not phrased as a question

Target feeling examples:

- zh: softly trying to mend
- en: a brief move toward making things gentler again
- ja: a quiet bid to soften and reconnect

## Explainability

Keep explainability minimal:

- one new rule id
- one `repair_bid` reason-family value
- one short decision summary
- `limited_stability_band` can remain `warming` in the first version
- one new decision-basis flag for active repair-reaching intent

Recommended explainability additions:

- `rule_id: repair_bid_signal`
- `reason_family: repair_bid`
- decision summary shaped like:
  - the turn is not only repair-shaped in context
  - it is actively trying to mend or reconnect
  - so the kernel responds with a small repair-reaching move instead of only receiving the explanation

Decision-basis support should reuse existing repair-window fields and add only:

- `repair_bid_intent: boolean`

## Tests

Required red-green coverage:

- planner resolves `repair_bid` for a qualifying `user_message`
- planner keeps explicit explanation-receiving cases on `repair_acknowledgement`
- planner does not let `repair_bid` steal withdrawal, retelling, or softer non-repair acts
- limited reply can safely fall back for `repair_bid`
- limited entry and runtime wiring surface the new act and audit fields
- await contract matches the intended light repair-opening contract

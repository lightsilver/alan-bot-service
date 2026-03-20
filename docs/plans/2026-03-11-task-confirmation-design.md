# Task Confirmation Design

## Purpose

Add a narrow `task_confirmation` act to the limited `user_message` path so explicit confirmation/acceptance of a concrete next step does not get flattened into generic `low_pressure_checkin`.

This is the next narrowest spec-listed slice after `open_question` because it is already part of the V1 act contract and await-contract vocabulary, while still being materially smaller and safer than `repair_bid` or `protest_bid`.

## Why This Next

Current implemented limited-path coverage already handles:

- `low_pressure_checkin`
- `emotional_bid`
- `open_question`
- `reassurance_request`
- `closure`
- `repair_acknowledgement`
- `withdrawal_marker`
- `retelling_update`

Remaining spec-listed behavior acts not yet implemented on this path are:

- `task_confirmation`
- `repair_bid`
- `protest_bid`

`task_confirmation` is the most natural next step because:

- it stays in the same low-risk reply family as the current soft-contact acts
- it has a clear V1 spec slot without requiring broader explainability taxonomy expansion
- it can be routed with one narrow intent signal instead of requiring the heavier rupture / escalation semantics needed by `repair_bid` or `protest_bid`

## Scope

In scope:

- limited `user_message` planner act coverage for `task_confirmation`
- one minimal upstream confirmation signal needed to route it cleanly
- minimal limited reply fallback support
- minimal audit/explainability support
- focused tests across planner, limited entry, limited reply, and runtime wiring

Out of scope:

- tool orchestration or real task execution
- proactive or `direct_message` support
- broad logistics/dialog state management
- multi-step planning or a second generator

## Priority Position

`task_confirmation` should rank below:

- `retelling_update`
- `repair_acknowledgement`
- `withdrawal_marker`

It should rank above:

- `open_question`
- `closure`
- `low_pressure_checkin`

It should only fire when the turn is clearly confirming or accepting a concrete next step, not when the user is still exploring, reassuring, repairing, or simply staying in contact.

## Trigger Shape

The first version should require all of the following:

- `trigger === user_message`
- `behavior_hint.stance === soft_approach`
- no pending retelling hook
- not a repair window
- not withdrawal pressure
- not reassurance-seeking
- not emotional-presence bidding
- not curiosity / follow-up questioning
- a narrow confirmation signal that the turn is accepting or confirming a concrete next step already on the table

Because the current limited path does not yet expose a task-confirmation signal, this slice should begin by adding one minimal interpretation flag rather than teaching the planner to parse raw message text directly.

Recommended minimal signal:

- `task_confirmation_intent: boolean`

That signal should only be true for turns shaped like:

- explicit agreement to do the next step
- explicit confirmation that a concrete plan/instruction is okay
- low-emotion, low-ambiguity acceptance rather than open-ended discussion

## Planner Contract

`task_confirmation` should stay tight:

- `reply_length: micro` or `short`
- `delivery_style: single`
- `question_count_max: 0`
- `may_open_new_topic: false`
- `ending_shape: soft_close`

Content intent:

- briefly confirm the concrete next step
- avoid introducing new logistics
- avoid emotional over-reading
- avoid turning the turn back into a question

The first version should keep `tool_orchestration_blueprint.tool_needed = false`.

## Await Contract

Use the spec-listed `task_confirmation` await kind only if the final planner shape still meaningfully creates a wait.

Recommended first cut:

- `expects_reply: false`
- `kind: task_confirmation`
- `response_weight: 0`

That keeps the act spec-aligned without pretending the first version has a richer task lifecycle than it actually does.

## Limited Reply Fallback

Add one minimal safe fallback template per language.

The fallback should feel like:

- brief confirmation
- grounded and practical
- no pressure
- no added asks
- no emotional escalation

## Explainability

Keep explainability minimal:

- one new rule id
- one `task_confirmation` reason-family value
- one short decision summary
- `limited_stability_band` can remain `warming`
- one decision-basis flag for the confirmation signal

## Tests

Required red-green coverage:

- planner resolves `task_confirmation` for a qualifying `user_message`
- planner does not steal `open_question`, reassurance, repair, withdrawal, or generic soft-contact turns
- limited reply can safely fall back for `task_confirmation`
- limited entry and runtime wiring surface the new act and audit fields

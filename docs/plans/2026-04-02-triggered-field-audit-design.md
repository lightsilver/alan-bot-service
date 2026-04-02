# Triggered Field Audit Design

**Goal:** Turn the remaining `expected_empty` fields into intentionally triggered, production-verifiable evidence instead of leaving them as passive optional fields.

## Scope

This design covers four fields that still need deeper audit treatment:

1. `card_data.custom_emotions`
2. `s1.custom_deltas`
3. `cognitive_modifiers[*]`
4. `s1.social_actions`

The first three are primarily trigger / seed problems.

The fourth is a product-path design gap: the current repo-shipped PG chat path does not reliably provide `socialContext` to S1, and the PG adapter does not currently execute social actions through a persistent PG-backed sink when Event Bus is absent.

## Design

### A. `custom_emotions` and `custom_deltas`

Use a controlled production workspace to seed deterministic `behavioral_engine.custom_emotions` into `alan_profile.card_data`.

Requirements:

- seed at least one clearly nameable emotion such as `jealousy` or `protectiveness`
- keep projection explicit so downstream core emotion changes are inspectable
- run a targeted chat that naturally evokes that custom emotion
- verify:
  - card data contains `custom_emotions`
  - S1 prompt received custom emotion names
  - `system1_output_raw.custom_deltas` is non-empty
  - custom state and projected core emotion changed
  - field-audit witness becomes `verified`

### B. `cognitive_modifiers[*]`

Use the deterministic await-breach path, not a vague planner-only path.

Requirements:

- seed an `active` `await_contract` in production behavior state
- set `soft_expires_at` / `hard_expires_at` so the next chat lands in a known breach window
- trigger one real chat
- verify:
  - `time-sync` adds `feeling_ignored`
  - `behavior_state_post.cognitive_modifiers` is non-empty
  - prompt prose or planner read-back sees the active modifier
  - field-audit witness becomes `verified`

### C. `social_actions`

Fix the product path instead of pretending repeated runs will solve it.

Current problem:

- `Pipeline` only asks S1 for `social_actions` when `socialContext` is present
- repo-shipped production has `ALAN_EVENT_BUS_URL=""`
- therefore PG chat path has no normal source for `socialContext`
- even if S1 produced `social_actions`, PG adapter currently only registers `DeliveryAdapter`, so `post_moment` / `like` / `comment` do not execute through a persistent PG-backed sink

Required production-path fix:

1. Build `socialContext` on the PG path from PG-backed sources, without requiring Event Bus
2. Feed that context into S1 via `event.metadata.__social_context` or equivalent explicit PG-path input
3. Add a PG-backed social action adapter that persists social actions into collective/public-life observability, even when Event Bus is absent

Recommended social context content:

- latest completed public-life presence summary
- selected recent collective event log entries
- bounded, redact-safe public/social activity summary

Recommended PG social action sink:

- append structured events into `alan_collective_event_log`
- use non-redacted payload keys such as:
  - `post_content`
  - `reaction_target`
  - `reaction_type`
  - `comment_content`

Verification target:

- S1 receives non-empty `socialContext`
- S1 emits non-empty `social_actions`
- pipeline materializes `post_moment` / `like` / `comment` actions
- PG adapter persists those social actions into a durable PG-backed audit surface
- field-audit witness becomes `verified`

## Implementation Order

1. Add PG social-context builder and thread it into S1
2. Add PG social-action adapter and durable persistence
3. Add targeted trigger script for `custom_emotions` / `custom_deltas`
4. Add targeted trigger script for `cognitive_modifiers[*]`
5. Run production verification and update witness evidence

## Acceptance Criteria

For one controlled production workspace / trace set:

- `card_data.custom_emotions` is non-empty and `verified`
- `s1.custom_deltas` is non-empty and `verified`
- `cognitive_modifiers[*]` is non-empty and `verified`
- `s1.social_actions` is non-empty and `verified`
- each field has both:
  - logic-level explanation of why it fired
  - trace/log-level proof of read / compute / write

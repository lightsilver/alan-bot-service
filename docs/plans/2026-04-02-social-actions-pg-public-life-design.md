# Social Actions PG/Public-Life Migration Design

**Date:** 2026-04-02

**Status:** Design only, no implementation in this document

**Goal:** Replace the current optional `event-bus` dependency for `socialContext` input and `social_actions` execution with a PG/public-life-native main path that fits the actual deployed topology of `soulvai2 + alan-bot-service`.

## Why This Exists

The current `social_actions` feature was originally designed around a third service:

- agent registration to an external event bus
- heartbeat polling against that bus
- event ingestion from that bus
- posting `post_moment` / `like` / `comment` actions back to that bus

That design left two current problems:

1. The repo-shipped production path does not actually run a clearly owned standalone event-bus service.
2. The production PG chat path therefore often has no `socialContext`, so S1 has no normal way to produce `social_actions`.

This is an architectural mismatch:

- historical design expected `Alan + Event Bus + product`
- actual deployed topology is `soulvai2 + alan-bot-service`

The fix is not "guess a URL for `ALAN_EVENT_BUS_URL`".  
The fix is to make social context and social action persistence first-class PG/public-life behavior on the main product path.

## Scope

This design covers:

1. replacing `socialContext` acquisition on the PG main path
2. replacing social action execution on the PG main path
3. preserving trace/debug/auditability
4. keeping backward compatibility where useful

This design does **not** require:

1. deleting all legacy event-bus code immediately
2. redesigning the full public-life model
3. changing the core meaning of `System1.social_actions`

## Non-Goals

1. Rebuilding a generic distributed event bus inside this repo
2. Turning every private chat turn into a public post
3. Making `social_actions` mandatory on every run
4. Solving all public feed product design in one pass

## Current Reality

### Current `socialContext` source

`Pipeline` only provides `socialContext` to S1 when `config.event_bus_url` is non-empty.

Today that path works like this:

1. fetch `${event_bus_url}/posts?agent_id=...&limit=5`
2. convert those posts into `## Recent Social Activity ...`
3. inject that prose into the S1 prompt

If `ALAN_EVENT_BUS_URL=""`, `socialContext` is absent.

### Current `social_actions` execution

S1 may return:

- `should_post`
- `post_content`
- `post_mood`
- `should_react`
- `react_target`
- `react_type`
- `react_content`

`pipeline.ts` turns that into actions:

- `post_moment`
- `like`
- `comment`

But on the PG main path, the local `ActionDispatcher` currently only registers:

- `DeliveryAdapter`

So those social actions are not executed into a durable PG-backed sink on the main path.

This means the current production behavior is effectively:

- `socialContext` often missing
- `social_actions` often absent upstream
- and even if present, not fully materialized downstream on the PG path

## Design Principles

1. `soulvai2` PG/public-life is the source of truth for social context on the main path
2. `social_actions` should persist into PG-backed observability/public-life surfaces, not vanish in memory
3. Private chat content must remain bounded/redacted; no raw private-text leakage into collective/public records
4. Trace/debug surfaces must remain glass-box and explain:
   - where social context came from
   - what S1 saw
   - what action was produced
   - where it was persisted
5. Event bus support, if retained, becomes optional compatibility, not a hidden main-path dependency

## Proposed Architecture

### A. Social context builder on PG path

Add a PG-native `socialContext` builder for private chat runs.

Recommended input sources:

1. `alan_collective_snapshot`
2. recent bounded entries from `alan_collective_event_log`
3. public-life scope data from `PublicLifeStore`
4. latest public presence summary / latest plaza anchor

The output should remain compact prose for S1, for example:

```text
## Recent Social Activity
- Recent public presence: quiet but active; latest hub=...
- Recent collective events:
  - social_post (mood=reflective, age=2h)
  - reaction(comment) on public thread (age=5h)
- Recent public-life anchor: ...
```

Requirements:

- redact private chat text
- include only bounded summaries
- cap entry count aggressively
- distinguish between "no social context exists" and "social context builder failed"

### B. Explicit metadata threading

On the PG main path, thread the built social context explicitly through event metadata, parallel to:

- `__behavior_runtime_context`
- `__full_path_context_snapshot`

Recommended field:

- `event.metadata.__social_context`

This keeps the contract explicit and traceable.

### C. S1 prompt contract stays the same

Do not redesign the S1 schema first.

Keep the existing semantics:

- if social context is provided, S1 may emit `social_actions`

That preserves compatibility with existing prompt/tool contracts and existing tests.

### D. PG-backed social action sink

Add a PG-native social action adapter for the PG engine path.

Recommended behavior:

1. `post_moment`
   - append a bounded structured event into `alan_collective_event_log`
   - event type example: `social_post`
   - payload: `{ content, mood, source: "s1_social_action" }`

2. `like`
   - append a structured collective/public-life event
   - event type example: `social_reaction`
   - payload: `{ reaction_type: "like", target, source: "s1_social_action" }`

3. `comment`
   - append a structured collective/public-life event
   - event type example: `social_reaction`
   - payload: `{ reaction_type: "comment", target, content, source: "s1_social_action" }`

This is enough for durable auditability and future feed/public-life projection, without pretending we already have a full public social network service.

### E. Adapter registration on PG path

Today the PG path constructs a local dispatcher with only `DeliveryAdapter`.

Change that so the PG path can also register:

- a PG-native social action adapter

This adapter should be main-path safe even when event bus is absent.

### F. Trace and field-audit updates

The trace must show:

1. social context source summary
2. `system1_output_raw.social_actions`
3. produced actions
4. PG persistence result

Field audit should upgrade `s1.social_actions` from:

- `expected_empty`

to:

- `verified`

when a controlled run provides social context and the model emits a social action.

## Data Model

### Social context input

No schema migration is strictly required if we only read existing:

- `alan_collective_snapshot`
- `alan_collective_event_log`
- public-life tables

### Social action output

Preferred initial sink:

- reuse `alan_collective_event_log`

Reason:

1. already PG-backed
2. already bounded/redacted-aware
3. already aligned with collective/public activity
4. lower migration cost than inventing a new social-post table immediately

If future product needs richer queryability, a dedicated table can be added later, but it should not block replacing the fake main-path event-bus dependency.

## Behavioral Semantics

### When should S1 post?

`social_actions` should remain optional and sparse.

Examples that should allow it:

1. recent meaningful public presence exists
2. the user message explicitly references public posting, comments, reactions, or social feed
3. public-life state indicates an externally oriented moment worth echoing

Examples that should not force it:

1. ordinary private reassurance turns
2. random private chat with no social context
3. high-sensitivity or high-boundary contexts

## Rollout Plan

### Phase 1: Read path

1. add PG-native social context builder
2. thread `__social_context`
3. confirm S1 prompt receives it
4. verify no regressions when context is absent

### Phase 2: Write path

1. add PG social action adapter
2. register it on PG engine path
3. persist social actions into collective/public-life audit sink
4. verify action execution is durable

### Phase 3: Controlled validation

1. run a controlled production trace where social context is definitely non-empty
2. trigger non-empty `social_actions`
3. verify field-audit and trace evidence

### Phase 4: Optional cleanup

1. deprecate event-bus-only assumptions in docs
2. keep legacy event-bus path as optional compatibility only if still needed

## Validation Plan

### Logic-level validation

Need proof of:

1. `socialContext` builder chooses the right bounded PG/public-life inputs
2. S1 prompt includes that context
3. S1 output produces non-empty `social_actions`
4. pipeline materializes concrete `post_moment` / `like` / `comment` actions
5. PG adapter persists those actions into a durable sink

### Production validation

For one controlled production workspace:

1. create or select bounded recent public-life / collective activity
2. run one real `/soulvai2/chat`
3. inspect:
   - logs
   - `alan_traces`
   - `alan_collective_event_log`
4. confirm `s1.social_actions` is `verified`

## Risks

1. Social context may become too verbose and distort S1 behavior
2. Public-life summaries may leak too much private meaning if not bounded carefully
3. Writing social actions into collective log without a stronger product policy may create noisy public-like artifacts
4. If S1 starts over-posting, product behavior may feel spammy

## Mitigations

1. keep social context short and bounded
2. redact private text aggressively
3. mark social-action-originated collective events with explicit source metadata
4. verify with controlled production traces before widening rollout

## Decision

The repo should stop treating `ALAN_EVENT_BUS_URL` as the default way to make `social_actions` real on the main product path.

For the deployed `soulvai2 + alan-bot-service` topology, the correct convergence path is:

1. PG/public-life-native social context input
2. PG/public-life-native social action persistence
3. event-bus path retained only as optional compatibility

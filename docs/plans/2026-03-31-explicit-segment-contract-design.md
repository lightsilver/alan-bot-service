# Explicit Segment Contract Design

Date: 2026-03-31

## Goal

Make `narration / dialogue / image` a first-class Alan-owned output contract instead of a route/frontend post-generation heuristic.

The primary truth should move from:

```text
reply text
-> backend parser guess
-> frontend fallback guess
```

to:

```text
Alan delivery layer canonical projection point
-> explicit structured segments
-> route / SSE / persistence / UI consume the same contract
```

## Scope

This design covers:

- non-streaming `/soulvai2/chat` and `/clawti/chat`
- streaming `/soulvai2/chat/stream` and `/clawti/chat/stream`
- backend persistence of `display_segments`
- trace/observability evidence
- compatibility fallback for old replies and legacy hosts

This design does **not** change:

- relationship/runtime behavior policy
- reply length policy
- warmth boost semantics
- frontend reveal cadence

## Problem

Today the system still depends on semantic parsing to recover `display_segments`.

That creates three structural problems:

1. backend parser and frontend parser can drift
2. language-specific heuristics become product-critical
3. trace/debug cannot clearly distinguish “generator intended narration” from “parser guessed narration”

The existing parser is still useful as a compatibility layer, but it should not remain the primary truth surface.

## Boundary Rule

This feature must preserve the Alan kernel boundary:

- `Alan behavior kernel` remains the source of structured output intent
- product adapters (`ClawtiEngine`, `soulvai2` routes) forward and persist that structured output
- frontend only renders or narrowly falls back

This feature must also preserve the trace contract:

- explicit segment output must be inspectable in trace
- fallback parsing must be distinguishable from native structured output
- production and synthetic/debug paths must remain separable

## Recommended Approach

### Option A: Alan-owned canonical segment projection point

Recommended.

In phase 1, the LLM still emits free-form text.

The architectural change is:

- move the canonical segmentation point into Alan-owned delivery/output shaping
- produce structured `display_segments` there
- stop treating route/frontend parsing as the primary truth
- add a new `ActionList.display_segments?: DisplaySegment[]` field, because the existing `ActionList.segments` field is already reserved for delay-based delivery segments

This is still parsing, but with clear ownership and one canonical projection point.

Advantages:

- single canonical truth
- no cross-surface drift
- cleaner streaming semantics
- easier route/persistence regression coverage
- future-compatible with richer segment types

Cost:

- requires delivery contract changes
- requires SSE additions
- requires trace/persistence compatibility work

### Option B: Stronger backend parser only

Not recommended as the long-term answer.

Advantages:

- smaller immediate change

Disadvantages:

- still heuristic
- still language-sensitive
- still leaves frontend/backend drift risk

### Option C: Frontend-first segmentation

Rejected.

Advantages:

- can improve product surface quickly

Disadvantages:

- backend contract stays weak
- persistence and trace stay ambiguous
- product shell becomes the hidden truth source

## Canonical Contract

### Real S2 Output Shapes We Must Support

Representative reply shapes from current Alan-style outputs:

1. Pure dialogue

```text
你好，今天过得怎么样？
```

2. Narration marker + plain dialogue continuation

```text
**陆戾把桌上的冷茶推远了一点，杯底在木面上擦出一声轻响。**

你要星星故事。行，但先把糖衣剥掉。
```

3. Mixed narration marker and quoted dialogue

```text
她走近一步，*轻轻握住你的手*“别紧张，我在这里。”
```

4. Dialogue-first line followed by third-person action line

```text
想问你，最近什么事最消耗你。
他指尖在屏幕边缘轻敲一下，像是还要补一句，最后停住了。
```

5. Pure narration

```text
他抬眼看了你一会儿，没急着开口。
```

These examples are why the contract must be validated against a canonical corpus instead of abstract heuristics alone.

### Non-streaming response

Routes should return:

```json
{
  "reply": "plain text full reply",
  "display_segments": [
    { "type": "narration", "content": "She steps closer." },
    { "type": "dialogue", "content": "Want to sit down?" }
  ]
}
```

Rules:

- `reply` remains for compatibility
- `display_segments` becomes canonical when explicitly produced
- parser-derived `display_segments` are only fallback output

### Segment schema

Minimum first-phase schema:

```ts
type DisplaySegment =
  | { type: 'narration'; content: string }
  | { type: 'dialogue'; content: string }
  | { type: 'image'; content: string; url: string };
```

Future fields are allowed, but phase 1 should stay minimal.

Image note:

- `image` segments are not expected to come from ordinary S2 prose parsing
- they are populated by the image-generation / visual-share pipeline or markdown-image compatibility handling
- the type stays in the contract because routes and persistence already support it

## Streaming Contract

### Requirement

Streaming SSE should also expose an explicit segment event, but not by trying to classify segment type mid-stream.

Mid-stream classification is not reliable because:

- a segment’s type may only become clear after it closes
- mixed narration/dialogue boundaries may only be obvious after more text arrives
- backtracking a segment type after the UI already rendered it is product-hostile

### Proposed phase-1 additive event

Keep existing Anthropic-style text events, and after the reply is complete emit:

```text
event: segments_complete
data: {
  "type": "segments_complete",
  "segment_source": "explicit",
  "display_segments": [
    { "type": "narration", "content": "She steps closer." },
    { "type": "dialogue", "content": "Want to sit down?" }
  ]
}
```

Compatibility rules:

- existing `content_block_*` / `message_*` events remain during rollout
- `segments_complete` is additive first
- clients may prefer `segments_complete.display_segments` when present

### Why additive first

This avoids breaking:

- old consumers
- replay tooling
- existing route tests
- any frontend still reading text deltas only

### Deferred streaming future

If a future generator can emit typed segment boundaries natively, then `segment_start / segment_delta / segment_stop` can be reconsidered.

That is not phase 1.

## Alan Internal Responsibility

The explicit segment contract should be produced inside Alan-owned delivery/output shaping, not in product UI code.

That means:

- the current parser/projection logic moves under Alan ownership
- the canonical call site should be inside the Alan runtime path before route settlement
- product routes should receive either:
  - explicit `display_segments`, or
  - a clearly marked fallback path

Phase-1 ownership choice:

- projector implementation: `src/action/adapters/display-segment-parser.ts`
- canonical call site: `src/coordinator/pipeline.ts` after final reply text is available and before the run result leaves the Alan runtime path
- this requires `src/coordinator/types.ts` to add `display_segments?: DisplaySegment[]` onto `ActionList`; it must not reuse the existing `segments?: Segment[]` field
- route-level parsing becomes fallback only

## Persistence

When explicit segments are present:

- persist them directly into `display_segments`

When explicit segments are absent:

- continue current parser fallback
- mark the source as fallback in trace/debug

Persistence priority:

1. explicit Alan-emitted segments
2. parser-derived fallback segments
3. null only when no safe structure can be produced

## Trace And Observability

Trace must record:

- raw reply text
- explicit `display_segments` when available
- whether the route used:
  - `segment_source = explicit`
  - `segment_source = parser_fallback`
- enough delivery metadata to reconstruct streamed segment order

This keeps the system glass-box instead of hiding contract failures behind UI behavior.

## Rollout Strategy

### Phase 1

- introduce an Alan-owned canonical segment projection point
- gate it behind `ALAN_EXPLICIT_SEGMENT_CONTRACT=false` by default
- keep parser fallback
- keep current text SSE
- add `segments_complete`
- persist and trace the new contract

### Phase 2

- switch route tests and product rendering to prefer the Alan-owned explicit segment contract
- keep fallback only for old/abnormal paths

### Phase 3

- evaluate whether parser can be reduced further
- keep only minimal backward-compatibility logic

## Risks

1. output contract drift between text reply and segment content
- Mitigation: verify concatenated segment text matches reply normalization rules

2. streaming duplication during compatibility window
- Mitigation: define clear client preference order when segment events exist

3. trace bloat
- Mitigation: store bounded segment arrays and compact segment event metadata

4. product adapters bypassing the new contract
- Mitigation: route-level tests on both `/soulvai2/*` and `/clawti/*`

## Acceptance Criteria

1. Alan runtime paths can produce canonical `display_segments` at one projection point instead of leaving first segmentation ownership to routes/frontend.
2. Non-streaming routes return explicit `display_segments` when available.
3. Streaming routes emit a post-completion `segments_complete` event.
4. Trace can distinguish explicit segment output from parser fallback.
5. Existing consumers still work during rollout.
6. Frontend fallback remains narrow and is no longer the primary truth source.
7. When the env gate is off, routes continue current parser fallback behavior and do not emit `segments_complete`.

## Recommendation

Proceed with an Alan-owned canonical segment projection point as phase 2 of the segment-contract workstream.

The current parser/corpus work remains valuable as compatibility hardening, but it should become fallback infrastructure rather than the main contract surface.

# Segment Contract Audit

Date: 2026-03-31

## Scope

This audit is only about the `narration / dialogue` segmentation contract for normal chat output.

It is **not** the same problem as:

- full-path runtime variable utilization
- front-end reveal cadence
- timestamp semantics

Those can interact with the user-visible symptom, but they are distinct repair surfaces.

## Problem Statement

The current system can render assistant output incorrectly as narration-only even when the text clearly contains dialogue.

The concrete symptom is not just "Chinese heuristics are weak." The deeper problem is:

1. there is no single canonical segment contract
2. backend parser and frontend parser have drifted
3. production Alan output examples were not used as the canonical regression set

## Current Pipeline Reality

### Backend

Current product routes derive `display_segments` via:

```text
result.reply
-> parseDisplaySegments()
-> route response display_segments
```

Primary code:

- `src/action/adapters/display-segment-parser.ts`
- `src/server/routes/shared/pg-chat-routes.ts`

### Frontend

Current chat rendering prefers server `displaySegments` when present, and only falls back to local parsing when server structure is absent or obviously unusable.

Primary code:

- `/Users/lightsilver/workspace/soulvai2/src/components/vibe/chat/chat-message-list.tsx`
- `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-text.ts`

## Root Cause

### Why 1

Why does a line with both speech and action sometimes render as narration-only?

- Because the backend parser is still heuristic and does not own a strict, explicit output contract from Alan.

### Why 2

Why is the heuristic brittle?

- Because it tries to infer dialogue/narration from prose shape after generation rather than from authoritative structure emitted by the generator.

### Why 3

Why does the frontend appear "smarter" than the backend?

- Because the frontend evolved a richer local parser for product rendering, while the backend parser remained simpler.

### Why 4

Why was this not caught earlier?

- Because no canonical production sample corpus existed for mixed `dialogue + narration` outputs.
- Parser tests were synthetic and too narrow.

### Why 5

Why is copying frontend logic into backend the wrong default?

- Because it would hide the deeper contract problem and create two large heuristic systems that must now stay in sync forever.

## Correct Direction

The correct direction is:

1. treat Alan output examples as the primary truth corpus
2. strengthen backend parsing from Alan-native examples first
3. only use frontend fallback as a narrow safety net
4. if needed, move toward an explicit canonical segment contract so the parser has less guessing to do

## Anti-Goals

Do **not**:

- copy the full frontend Chinese narration/dialogue classifier into backend
- silently let frontend become the primary segment truth without documenting it
- mix this work into the full-path variable convergence plan

## Companion Plan

Implementation companion:

- `docs/plans/2026-03-31-segment-contract-implementation-plan.md`

If this audit and the implementation plan ever disagree, this audit is the source of truth for the problem definition and boundaries.

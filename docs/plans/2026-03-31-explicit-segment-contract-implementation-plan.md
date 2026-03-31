# Explicit Segment Contract Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade Alan normal chat so non-streaming and streaming routes consume an Alan-owned canonical `display_segments` projection instead of treating route/frontend parser output as the primary truth.

**Architecture:** Promote segmentation ownership into one Alan-owned canonical projection point after final reply text is available. Preserve compatibility with existing text reply and parser fallback, upgrade SSE with a post-completion `segments_complete` event, and preserve the trace contract by recording explicit-vs-fallback segment provenance.

**Tech Stack:** TypeScript, Vitest, Hono routes, Alan delivery adapters, trace envelope persistence, SSE

---

### Task 0: Canonical Sample Corpus

**Files:**
- Modify: `docs/plans/2026-03-31-segment-contract-audit.md`
- Modify: `src/action/__tests__/fixtures/display-segment-samples.ts`

**Step 1: Verify and extend the canonical corpus first**

Include real Alan-style shapes for:

1. pure dialogue
2. pure narration
3. narration marker + plain dialogue continuation
4. mixed narration marker + quoted dialogue
5. dialogue-first + trailing third-person action line
6. image/markdown compatibility shape

**Step 2: Verify**

Run:

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts
```

Expected:
- corpus-backed parser tests are real and green before explicit-contract migration starts

### Task 1: Define the Explicit Segment Contract

**Files:**
- Modify: `src/server/config.ts`
- Modify: `docs/API-REFERENCE.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `src/action/adapters/display-segment-parser.ts`
- Modify: `src/coordinator/types.ts`

**Step 1: Add the env gate first**

Add:

```text
ALAN_EXPLICIT_SEGMENT_CONTRACT=false
```

Default:

- `false`

Gate-off behavior must be explicit:

- `pipeline.ts` does **not** set `result.display_segments`
- routes continue current `parseDisplaySegments(result.reply)` fallback behavior
- streaming routes do **not** emit `segments_complete`
- trace records `segment_source = parser_fallback`

**Step 2: Reuse the canonical segment type**

Phase-1 minimum:

```ts
type DisplaySegment =
  | { type: 'narration'; content: string }
  | { type: 'dialogue'; content: string }
  | { type: 'image'; content: string; url: string };
```

Do **not** create a duplicate type if the existing exported type can be reused.

Current canonical type location:

- `src/action/adapters/display-segment-parser.ts`

**Step 3: Define the new ActionList field name**

Do **not** reuse the existing:

- `segments?: Segment[]`

That field already means delay-based delivery segments from `message-splitter`.

Add a new field:

```ts
display_segments?: DisplaySegment[]
```

on `ActionList` in:

- `src/coordinator/types.ts`

**Step 4: Document route contract**

Specify:
- non-stream `display_segments`
- streaming `segments_complete`
- compatibility with existing text events

**Step 5: Verify**

Manual check:
- docs and types agree on names and event shapes

### Task 2: Add a Failing Delivery-Layer Test First

**Files:**
- Create: `src/coordinator/__tests__/explicit-segment-contract.test.ts`
- Modify: `src/server/routes/__tests__/soulvai2.test.ts`
- Modify: `src/server/routes/__tests__/clawti.test.ts`

**Step 1: Write failing tests for explicit segments**

Minimum assertions:

1. the Alan runtime result can carry canonical `display_segments` before route parser derivation
2. non-stream routes prefer explicit `display_segments` over parser fallback
3. stream routes emit additive `segments_complete` when canonical segments are available
4. gate-off keeps the old parser-based route behavior

**Step 2: Run red**

Run the smallest focused subset and confirm it fails because explicit segment output does not yet exist.

### Task 3: Implement the Canonical Projection Point

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/types.ts`
- Modify: `src/action/adapters/display-segment-parser.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/engine.ts`

**Step 1: Pick one owner and one call site**

Phase-1 ownership is:

- projector implementation lives in `src/action/adapters/display-segment-parser.ts`
- canonical call site lives in `src/coordinator/pipeline.ts` after final reply text is complete
- new field name is `result.display_segments`
- engines/routes consume `result.display_segments` when present

**Step 2: Introduce canonical `display_segments` into the run result**

Rules:
- the canonical projection point sets `display_segments`
- routes must not need to guess when explicit segments are present
- this is a new field on `ActionList`, not a reinterpretation of `segments`

**Step 3: Keep compatibility**

Still return:
- `reply`
- existing text `segments`

Do not remove old fields in phase 1.

**Step 4: Verify**

Run focused tests and confirm explicit segments flow end-to-end for non-stream routes.

### Task 4: Upgrade Streaming SSE With Post-Completion Segment Event

**Files:**
- Modify: `src/server/routes/shared/pg-chat-routes.ts`
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/server/routes/__tests__/soulvai2.test.ts`
- Modify: `src/server/routes/__tests__/clawti.test.ts`

**Step 1: Add additive `segments_complete`**

Do **not** attempt mid-stream `segment_start / segment_delta / segment_stop` in phase 1.

Instead emit:

```text
segments_complete
```

Injection point:

- emit it after `message_stop`
- the current relevant insertion point is in `src/server/routes/shared/pg-chat-routes.ts` right after the existing `message_stop` write path
- mirror the same contract in `src/server/routes/api-v1.ts`

**Step 2: Preserve compatibility**

Keep existing:
- `message_start`
- `content_block_start`
- `content_block_delta`
- `content_block_stop`
- `message_delta`
- `message_stop`

until consumers migrate.

**Step 3: Verify**

Add focused tests asserting `segments_complete` appears after text streaming completes.

### Task 5: Persist And Trace Segment Provenance

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/types/debug.ts`
- Modify: `src/server/__tests__/engine-full-path-trace.test.ts`
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Persist explicit segments directly**

When explicit segments exist:
- engine/route code should prefer `result.display_segments` and pass that downstream instead of calling `parseDisplaySegments(result.reply)`

When they do not:
- use parser fallback

Clarification:

- the persistence schema already stores `display_segments`
- the main code change is in route/engine selection of the segment source, not inventing a new persistence field

**Step 2: Record provenance**

Trace should capture:
- explicit segment payload if available
- whether source was `explicit` or `parser_fallback`

**Step 3: Verify**

Add deterministic tests proving:
- persistence prefers explicit segments
- trace records provenance

### Task 6: Keep Parser And Frontend Fallback As Compatibility Only

**Files:**
- Modify: `docs/plans/2026-03-31-segment-contract-audit.md`
- Maybe Modify: `src/action/__tests__/display-segment-parser.test.ts`

**Step 1: Re-scope parser**

Document and verify that parser remains:
- fallback for old replies
- fallback for abnormal output
- not the primary source when explicit segments are present

**Step 2: Keep frontend fallback narrow**

Do not expand frontend parser responsibilities as part of this plan.

### Task 7: Verification

**Files:**
- No new files required

**Run:**

```bash
pnpm exec vitest run src/action/__tests__/display-segment-parser.test.ts src/server/routes/__tests__/soulvai2.test.ts src/server/routes/__tests__/clawti.test.ts
pnpm exec vitest run src/coordinator/__tests__/explicit-segment-contract.test.ts src/server/__tests__/engine-full-path-trace.test.ts
pnpm exec tsc --noEmit
```

If trace/persistence tests are added, include them in the focused run.

### Task 8: Rollout And Claims

**Files:**
- Maybe Modify: `docs/plans/2026-03-31-explicit-segment-contract-design.md`

**Rules:**

Rollback:

- flip `ALAN_EXPLICIT_SEGMENT_CONTRACT=false` before reverting code

Do not claim:
- parser is no longer needed at all
- old consumers can be removed immediately
- all product surfaces have migrated

Claim only:
- explicit segment contract exists
- routes prefer it
- SSE emits `segments_complete`
- parser is now compatibility fallback

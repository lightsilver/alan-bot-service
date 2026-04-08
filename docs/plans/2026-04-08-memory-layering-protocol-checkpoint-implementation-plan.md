# Memory Layering, Protocol, and Checkpoint Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add kernel-owned layered memory injection, explicit memory protocol evidence, and async checkpoint persistence without creating a second memory truth source.

**Architecture:** Keep memory decisions inside the Alan behavior kernel and trace contract. Introduce a small protocol module plus a layered context builder that reuses the existing structured memory stores, then wire pipeline-side read/checkpoint decisions into prompt assembly and trace evidence. Adapters continue to pass scope and runtime metadata only; they do not own memory policy.

**Tech Stack:** TypeScript, Vitest, better-sqlite3 structured memory store, PG-backed trace persistence, Alan coordinator/pipeline

**Quality Gate:** No phase is considered complete on unit tests alone. Each feature slice must pass:
- deterministic unit/contract coverage
- trace witness coverage for memory tier selection and checkpoint decisions
- regression E2E for existing chat flows
- capability E2E proving the new layering/protocol/checkpoint behavior actually appears in real runs
- `pass^3` for critical regression paths and `pass@3` for new capability paths

---

### Task 1: Define the kernel memory protocol contract

**Files:**
- Create: `src/memory/protocol.ts`
- Modify: `src/types/debug.ts`
- Modify: `src/memory/types.ts`
- Test: `src/server/__tests__/engine-full-path-trace.test.ts`

**Step 1: Write the failing test**

Add assertions that `full_path_evidence` can carry a structured memory protocol section with:
- read policy
- resolved read tier
- evidence source list
- checkpoint decision

Example target shape:

```ts
expect(envelope.full_path_evidence?.memory_protocol).toEqual(
  expect.objectContaining({
    read_policy: expect.objectContaining({
      must_lookup_memory: true,
      reason: 'historical_reference',
    }),
    read_result: expect.objectContaining({
      tier: 'l2_recall',
      hits: 2,
    }),
    checkpoint: expect.objectContaining({
      should_checkpoint: false,
    }),
  }),
);
```

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts`

Expected: FAIL because `memory_protocol` is not defined in trace types / envelope shape.

**Step 3: Write minimal implementation**

Add typed protocol contracts:

```ts
export type MemoryReadTier = 'l0_identity' | 'l1_hot' | 'l2_recall' | 'none';

export interface MemoryReadPolicy {
  must_lookup_memory: boolean;
  reason:
    | 'historical_reference'
    | 'relationship_state'
    | 'commitment_status'
    | 'preference_lookup'
    | 'none';
}

export interface MemoryCheckpointDecision {
  should_checkpoint: boolean;
  trigger:
    | 'turn_interval'
    | 'memory_consolidation'
    | 'manual'
    | 'none';
}
```

Extend debug / trace evidence types so the pipeline can persist this contract without `any`.

**Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts`

### Task 2: Build a reusable layered memory context builder

**Files:**
- Create: `src/memory/context-builder.ts`
- Create: `src/memory/__tests__/context-builder.test.ts`
- Modify: `src/memory/store.ts`
- Test: `src/memory/__tests__/store.test.ts`

**Step 1: Write failing tests**

Cover:
- L0 returns a very short identity/runtime block
- L1 returns a bounded hot-memory block using existing structured memory
- L2 returns a bounded recall block based on query/topic input
- empty stores degrade cleanly to `undefined` instead of noisy filler text

Example expectations:

```ts
const result = buildLayeredMemoryContext(store, {
  query: '她之前答应过什么',
  l0FactLimit: 3,
  l1EpisodeLimit: 4,
  l2FactLimit: 5,
});

expect(result.l0Identity).toContain('FACT');
expect(result.l1Hot).toContain('EPISODE');
expect(result.l2Recall).toContain('COMMITMENT');
expect(result.readResult.tier).toBe('l2_recall');
```

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/memory/__tests__/context-builder.test.ts`
- `pnpm exec vitest run src/memory/__tests__/store.test.ts`

Expected: FAIL because `buildLayeredMemoryContext()` does not exist.

**Step 3: Write minimal implementation**

Create a small builder that reuses store APIs instead of re-querying elsewhere:

```ts
export interface LayeredMemoryContext {
  l0Identity?: string;
  l1Hot?: string;
  l2Recall?: string;
  readResult: {
    tier: MemoryReadTier;
    hits: number;
    sources: string[];
  };
}

export function buildLayeredMemoryContext(
  store: StructuredMemoryStore,
  input: LayeredMemoryContextInput,
): LayeredMemoryContext
```

In `StructuredMemoryStore`, add focused helpers instead of overloading a single string renderer:
- `getIdentityContext()`
- `getHotPromptContext()`
- `getRecallPromptContext(queryLike, options)`

Do not add embeddings or a new vector layer in this task.

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/memory/__tests__/context-builder.test.ts src/memory/__tests__/store.test.ts`

### Task 3: Upgrade prompt assembly from one memory block to layered blocks

**Files:**
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/__tests__/prompt-block-layering.test.ts`
- Modify: `src/coordinator/__tests__/assembler-quality.test.ts`

**Step 1: Write failing tests**

Add prompt assembly cases that prove:
- L0/L1 are stable prompt blocks with strict budgets
- L2 is omitted when not needed
- L2 is injected when recall is requested
- block ordering remains deterministic relative to social / goal / relationship context

Example assertions:

```ts
const result = assemble(makeParams({
  memoryIdentityContext: 'L0: bonded companion remembers...',
  memoryHotContext: 'L1: recent facts and commitments...',
  memoryRecallContext: 'L2: user previously promised to send photos...',
}));

expect(result.system).toContain('L0: bonded companion remembers');
expect(result.system).toContain('L1: recent facts and commitments');
expect(result.messages.at(-1)?.content).toContain('L2: user previously promised');
```

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/prompt-block-layering.test.ts`
- `pnpm exec vitest run src/coordinator/__tests__/assembler-quality.test.ts`

Expected: FAIL because assembler only understands `memoryContext`.

**Step 3: Write minimal implementation**

Replace the single field with explicit layered fields:

```ts
memoryIdentityContext?: string;
memoryHotContext?: string;
memoryRecallContext?: string;
```

Budget rules:
- L0 identity: tiny, always eligible
- L1 hot: bounded, always eligible
- L2 recall: only when the pipeline marks lookup as needed

Preserve backward compatibility during rollout by letting legacy `memoryContext` map to L1 until all call sites are updated.

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/prompt-block-layering.test.ts src/coordinator/__tests__/assembler-quality.test.ts`

### Task 4: Wire memory read policy and layered context selection into the pipeline

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/__tests__/full-path-context.test.ts`
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
- Modify: `src/server/__tests__/engine-full-path-variable-consumption.test.ts`

**Step 1: Write failing tests**

Add pipeline / PG-path assertions that:
- historical / commitment / preference turns set `must_lookup_memory=true`
- layered context is built and passed into the assembler
- trace evidence captures selected tier, hit counts, and reasons
- non-historical turns stay on L0/L1 only

Example expectation:

```ts
expect(persisted.traceRecord?.stage_envelope?.full_path_evidence?.memory_protocol).toEqual(
  expect.objectContaining({
    read_policy: expect.objectContaining({
      must_lookup_memory: true,
      reason: 'commitment_status',
    }),
    read_result: expect.objectContaining({
      tier: 'l2_recall',
      hits: expect.any(Number),
    }),
  }),
);
```

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/full-path-context.test.ts`
- `pnpm exec vitest run src/server/__tests__/engine-full-path-variable-consumption.test.ts`
- `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

Expected: FAIL because the pipeline does not compute memory read policy or persist layered evidence.

**Step 3: Write minimal implementation**

In `pipeline.ts`:
- derive `MemoryReadPolicy` from current turn + metadata
- build layered contexts via `buildLayeredMemoryContext()`
- pass L0/L1/L2 fields into `assemble()`
- add trace-safe evidence:

```ts
memory_protocol: {
  read_policy,
  read_result,
  checkpoint,
}
```

Keep the decision kernel-owned. Product adapters must not implement their own memory-read heuristics.

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/full-path-context.test.ts src/server/__tests__/engine-full-path-variable-consumption.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

### Task 5: Add async checkpoint policy and integrate it with the memory queue

**Files:**
- Create: `src/memory/checkpoint-policy.ts`
- Create: `src/coordinator/__tests__/memory-checkpoint.test.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/server/__tests__/engine-full-path-trace.test.ts`

**Step 1: Write failing tests**

Cover:
- turn-count trigger checkpoints after N user turns
- `memory_consolidation.should_save=true` forces a checkpoint
- checkpoint enqueue stays async and does not block reply generation
- trace evidence records whether checkpoint fired and why

Example expectations:

```ts
const decision = decideMemoryCheckpoint({
  turnCountSinceLastCheckpoint: 8,
  memoryConsolidationRequested: false,
  triggerType: 'user_message',
});

expect(decision).toEqual({
  shouldCheckpoint: true,
  trigger: 'turn_interval',
});
```

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/memory-checkpoint.test.ts`
- `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts`

Expected: FAIL because checkpoint policy does not exist.

**Step 3: Write minimal implementation**

Introduce a tiny policy module:

```ts
export function decideMemoryCheckpoint(input: {
  turnCountSinceLastCheckpoint: number;
  memoryConsolidationRequested: boolean;
  triggerType: string;
}): MemoryCheckpointDecision
```

In the pipeline:
- compute checkpoint decision after S1 + memory actions
- enqueue structured memory persistence via existing `memoryQueue`
- record checkpoint reason in trace evidence

Do not add stop-hook blocking behavior. This task is async kernel-side checkpointing only.

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/coordinator/__tests__/memory-checkpoint.test.ts src/server/__tests__/engine-full-path-trace.test.ts`

### Task 6: Update architecture docs and verification tooling

**Files:**
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/INTEGRATION-GUIDE.md`
- Modify: `package.json`
- Create: `scripts/verify-memory-layering.ts`
- Test: `src/server/__tests__/engine-full-path-trace.test.ts`

**Step 1: Write failing verification expectations**

Add a small test or fixture-based assertion that the verification script can identify:
- L0/L1-only runs
- L2 recall runs
- checkpointed runs
- missing memory protocol evidence

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts`

Expected: FAIL because no verification command or docs references exist.

**Step 3: Write minimal implementation**

Document the new contract:
- kernel owns memory policy
- adapters only pass scope/runtime facts
- trace must carry memory protocol evidence

Add a script and package command:

```json
{
  "scripts": {
    "verify:memory:layering": "node --import tsx scripts/verify-memory-layering.ts"
  }
}
```

The verification script should inspect recent traces and report:
- runs with `must_lookup_memory=true`
- selected memory tier
- checkpoint trigger counts
- missing evidence cases

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts`

### Task 7: Define E2E acceptance matrix for correctness and consistency

**Files:**
- Create: `.Codex/evals/memory-layering-e2e.md`
- Create: `scripts/verify-memory-e2e.ts`
- Modify: `package.json`
- Test: `src/scripts/__tests__/multi-turn-e2e.test.ts`

**Step 1: Write failing test**

Add or extend a script-level test that asserts the E2E verifier can classify:
- baseline-consistent run
- improved run with L2 memory recall evidence
- regression run with missing memory protocol evidence
- checkpoint-triggered run

Example eval record:

```md
[REGRESSION EVAL: memory-layering-baseline]
Baseline:
  - no memory-related 5xx / empty reply
  - no loss of SSE stream shape
  - no loss of PG chat persistence
Required:
  - pass^3 on authenticated chat flow
  - pass^3 on direct bot-service flow

[CAPABILITY EVAL: layered-memory-read]
Required:
  - trace shows `must_lookup_memory=true`
  - trace shows `tier='l2_recall'`
  - reply remains non-empty and on-tone
Target:
  - pass@3 >= 2/3 initially
```

**Step 2: Run test to verify it fails**

Run:
- `pnpm exec vitest run src/scripts/__tests__/multi-turn-e2e.test.ts`

Expected: FAIL because the E2E verifier and eval file do not exist.

**Step 3: Write minimal implementation**

Create a lightweight E2E acceptance harness that records three acceptance classes:
- **Regression safety:** existing chat path remains valid
- **Behavior consistency:** same prompt family still yields non-degraded style / structure
- **Memory capability:** new tiered recall / checkpoint evidence appears when expected

Add package command:

```json
{
  "scripts": {
    "verify:memory:e2e": "node --import tsx scripts/verify-memory-e2e.ts"
  }
}
```

`verify-memory-e2e.ts` should:
- run direct bot-service and authenticated product-path probes
- inspect recent traces for `memory_protocol`
- report pass/fail for each eval row
- support repeated runs for `pass^3`

**Step 4: Run test to verify it passes**

Run:
- `pnpm exec vitest run src/scripts/__tests__/multi-turn-e2e.test.ts`

### Task 8: Run E2E acceptance flow against real pipeline

**Files:**
- No code changes required

**Step 1: Start / verify services**

Run:
- `curl -fsS http://localhost:3000/api/ping`
- `curl -fsS http://127.0.0.1:7090/api/v1/health`

Expected:
- both return success
- no stale local environment assumptions

**Step 2: Run direct bot-service regression E2E**

Run:

```bash
curl -N -X POST http://127.0.0.1:7090/soulvai2/chat/stream \
  -H "x-service-key: <service-key-if-configured>" \
  -H "Content-Type: application/json" \
  -d '{"workspace_key":"<wk>","user_id":"<uid>","character_id":"<agent-id>","message":"Remember what I promised earlier and answer in one warm sentence.","response_locale":"en","response_locale_policy":"follow_user_locale","preferred_output_locale":"en"}' \
  2>/dev/null | head -50
```

Accept only if:
- SSE event structure is valid
- first visible content is non-empty
- no `...` placeholder reply
- trace shows `memory_protocol`

**Step 3: Run authenticated soulvai2 product-path regression E2E**

Run:

```bash
curl -s -c /tmp/memory-e2e-cookies.txt -X POST http://localhost:3000/api/auth/sign-in/email \
  -H 'Content-Type: application/json' \
  -d '{"email":"e2e-test@clawti.com","password":"E2eTest1234!"}'

curl -N -b /tmp/memory-e2e-cookies.txt -X POST http://localhost:3000/api/vibe/agents/1/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"What did you remember from before? Reply in one warm English sentence.","responseLocale":"en"}' \
  2>/dev/null | head -80
```

Accept only if:
- `200`
- `X-Vibe-Engine: bot-service`
- visible text is coherent and non-empty
- successful turn emits commit/persistence completion events

**Step 4: Run consistency E2E against a fixed prompt set**

Use a fixed set of prompts covering:
- non-memory small talk
- historical reference
- commitment follow-up
- preference lookup
- long multi-turn session triggering checkpoint

For each prompt family, record:
- reply non-emptiness
- no forbidden structural regression (`...`, abrupt cut-off, missing SSE close)
- expected memory tier (`none/L0-L1/L2`)
- whether checkpoint should fire

Critical flows must pass `pass^3`:
- direct bot-service historical-reference prompt
- authenticated product-path historical-reference prompt
- non-memory small-talk prompt

**Step 5: Inspect traces as witness evidence**

Use trace APIs / local trace inspection to confirm:
- `memory_protocol.read_policy.must_lookup_memory`
- `memory_protocol.read_result.tier`
- `memory_protocol.read_result.hits`
- `memory_protocol.checkpoint.should_checkpoint`
- prompt context contains the correct L0/L1/L2 blocks

Any run that has a “good-looking reply” but missing witness evidence is a FAIL, not a pass.

**Step 6: Verify persistence and restart safety**

After a successful checkpoint-triggering run, verify:
- PG chat history/session persisted
- structured memory entries persisted
- a follow-up turn after restart still has valid recall behavior

If possible, reuse existing drills:
- `pnpm drill:restart-persistence`
- `pnpm verify:soulvai2:dual-user-live-proof`

Acceptance rule:
- no loss of chat/history alignment
- no loss of recall after restart

### Task 9: Full verification sweep

**Files:**
- No code changes required

**Step 1: Run targeted unit tests**

Run:
- `pnpm exec vitest run src/memory/__tests__/store.test.ts src/memory/__tests__/context-builder.test.ts`
- `pnpm exec vitest run src/coordinator/__tests__/prompt-block-layering.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/__tests__/full-path-context.test.ts src/coordinator/__tests__/memory-checkpoint.test.ts`
- `pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts src/server/__tests__/engine-full-path-variable-consumption.test.ts`
- `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 2: Run broader safety checks**

Run:
- `pnpm exec tsc --noEmit`
- `pnpm exec vitest run src/action/__tests__/memory.test.ts src/storage/pg/__tests__/memory-pg.test.ts src/__tests__/api-v1-routes.test.ts`

**Step 3: Run memory-layering verification**

Run:
- `pnpm exec tsx scripts/verify-memory-layering.ts`
- `pnpm exec tsx scripts/verify-memory-e2e.ts`

**Step 4: Summarize evidence**

Report:
- which turn classes stayed on L0/L1 only
- which turn classes escalated to L2 recall
- how often checkpoints fired and why
- whether any route bypassed kernel-owned memory policy
- whether critical E2E flows achieved `pass^3`
- whether new capability E2E achieved target `pass@3`

# Memory V2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Incrementally ship Memory V2 for `alan-bot-service` by first fixing commitment scope routing, then adding journal/projection infrastructure, then introducing query-aware layered retrieval, and finally layering in atomic facts and foresight without breaking the legacy prompt contract.

**Architecture:** Keep `commitments` as the operational source of truth, add `memory_turn_journal` plus `memory_projection_state` as the append-only/replay substrate, build a query-aware `LayeredMemorySelector` + formatter behind the existing `memoryContext` seam, and add atomic facts / foresight as derived PG read models. Preserve public route behavior until the admin-only parity path is stable and feature-flagged rollout gates are green.

**Tech Stack:** TypeScript, Hono, Vitest, PostgreSQL via `pg`, current PG-backed structured memory adapter in `src/storage/pg/clawti-memory-pg.ts`, legacy in-process `StructuredMemoryStore` logic in `src/memory/store.ts`.

---

### Task 1: Fix Commitment Scope Thread-Through First

**Files:**
- Modify: `src/server/routes/api-v1.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing route tests**

Add assertions to the existing PG memory route coverage so both commitment list and commitment status update pass `user_id` into the engine path.

```ts
expect(listCommitmentsMock).toHaveBeenCalledWith({
  workspace_key: 'ws-1',
  user_id: 'user-a',
  status: 'open',
  limit: 5,
});

expect(setCommitmentStatusMock).toHaveBeenCalledWith({
  workspace_key: 'ws-1',
  user_id: 'user-a',
  id: 1,
  status: 'done',
  completed_at: undefined,
});
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the current route/engine signatures drop `user_id` for commitment list/status updates.

**Step 3: Write the minimal implementation**

- Update `api-v1.ts` to thread `clawtiScope.userId` into `listCommitments` and `setCommitmentStatus`.
- Update `clawti-engine.ts` method signatures so commitment reads and status transitions resolve the private scope key before calling `withStructuredMemoryStore`.

```ts
async listCommitments(input: {
  workspace_key: string;
  user_id?: string;
  status?: CommitmentMemory['status'] | 'all';
  limit?: number;
}) {
  const stateScopeKey = this.resolvePrivateStateScopeKey(
    input.workspace_key,
    input.user_id,
  );
  return this.withStructuredMemoryStore(stateScopeKey, (store) =>
    store.listCommitments({ status: input.status, limit: input.limit }));
}
```

**Step 4: Run tests and typecheck**

Run:

```bash
pnpm vitest run src/__tests__/api-v1-routes.test.ts
pnpm typecheck
```

Expected: PASS for the route coverage and no new type errors.

**Step 5: Commit**

```bash
git add src/server/routes/api-v1.ts src/storage/pg/clawti-engine.ts src/__tests__/api-v1-routes.test.ts
git commit -m "fix: thread private scope through commitment routes"
```

### Task 2: Add Memory Turn Journal DDL and PG Helper Primitives

**Files:**
- Create: `migrations/008_memory_turn_journal.sql`
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts`
- Test: `src/storage/pg/__tests__/runtime-ddl-guard.test.ts`

**Step 1: Write the failing PG adapter tests**

Add focused tests for:
- creating/loading `alan_memory_turn_journal` and `alan_private_memory_turn_journal`
- preserving `workspace_key` + `user_id`
- exposing a helper for append operations

```ts
expect(
  clawtiQueryMock.mock.calls.some((call) =>
    String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_turn_journal'),
  ),
).toBe(true);
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/runtime-ddl-guard.test.ts
```

Expected: FAIL because the journal tables and helper methods do not exist yet.

**Step 3: Write the minimal implementation**

- Add migration `008_memory_turn_journal.sql` with:
  - `clawti.alan_memory_turn_journal`
  - `clawti.alan_private_memory_turn_journal`
  - `clawti.alan_memory_projection_state`
  - `clawti.alan_private_memory_projection_state`
- Add DDL guards in `clawti-memory-pg.ts`
- Add typed helper methods such as:
  - `appendMemoryJournalEvent(...)`
  - `upsertProjectionState(...)`
  - `listRecentJournalEvents(...)`

```ts
export interface MemoryJournalEventInput {
  workspaceKey: string;
  userId?: string | null;
  eventType: string;
  sourceClass: 'structured_write' | 'tagged_memory' | 'raw_turn' | 'episode_fallback' | 'commitment_transition' | 'proactive_side_effect';
  turnId?: string | null;
  occurredAt: string;
  actorRole?: string | null;
  source?: string | null;
  contentText?: string | null;
  contentJson?: Record<string, unknown> | null;
  correlationId?: string | null;
  causationEventId?: string | null;
  metadata?: Record<string, unknown> | null;
}
```

**Step 4: Run tests and migration-health coverage**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/runtime-ddl-guard.test.ts src/storage/pg/__tests__/apply-pg-migrations-script.test.ts
pnpm typecheck
```

Expected: PASS, with both shared/private DDL paths covered.

**Step 5: Commit**

```bash
git add migrations/008_memory_turn_journal.sql src/storage/pg/clawti-memory-pg.ts src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/runtime-ddl-guard.test.ts
git commit -m "feat: add memory turn journal schema and pg helpers"
```

### Task 3: Implement Journal Event Emission and Causal Ordering

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Modify: `src/memory/store.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-behavior.test.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-concurrency.test.ts`
- Create: `src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts`

**Step 1: Write the failing journal emission tests**

Cover:
- `turn.user`
- `turn.assistant`
- `memory.write` / `memory.summary`
- `memory.commitment_status_changed`
- `proactive.reminder_sent`
- per-scope monotonic ordering and source-class tagging

```ts
expect(events).toEqual([
  expect.objectContaining({ event_type: 'turn.user', source_class: 'raw_turn' }),
  expect.objectContaining({ event_type: 'turn.assistant', source_class: 'raw_turn' }),
  expect.objectContaining({ event_type: 'memory.write', source_class: 'structured_write' }),
]);
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
```

Expected: FAIL because the engine does not emit journal events yet.

**Step 3: Write the minimal implementation**

- Add journal append calls in the engine run path.
- Keep current live timing intact:
  - `turn.user` first
  - `turn.assistant` after reply generation
  - `memory.write` / `memory.summary` after the update-memory path
- Add journal emission from commitment transitions/reminders.
- Do not make journal failures block chat; surface errors into projection/journaling health instead.

```ts
await this.appendJournalEvent({
  workspaceKey,
  userId: runContext.userId ?? null,
  eventType: 'turn.user',
  sourceClass: 'raw_turn',
  actorRole: 'user',
  occurredAt: enrichedEvent.timestamp,
  contentText: enrichedEvent.content,
  correlationId: result.trace_id ?? null,
});
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
pnpm typecheck
```

Expected: PASS, including non-blocking error-path coverage for journal append failures.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-engine.ts src/storage/pg/clawti-memory-pg.ts src/memory/store.ts src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
git commit -m "feat: emit scoped memory journal events"
```

### Task 4: Add Projection State Plumbing and Admin Inspection Surfaces

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/routes/admin.ts`
- Test: `src/server/routes/__tests__/admin.test.ts`
- Create: `src/storage/pg/__tests__/clawti-memory-projection-state.test.ts`

**Step 1: Write the failing tests**

Add admin coverage for:
- `GET /admin/memory/journal`
- `GET /admin/memory/projection-state`
- read-only diagnostic responses when projector status is `error`

```ts
expect(body.status).toBe('ok');
expect(body.events[0]).toMatchObject({ event_type: 'turn.user' });
expect(body.projection_state[0]).toMatchObject({ projector_name: 'layered_context', status: 'idle' });
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-projection-state.test.ts
```

Expected: FAIL because the routes and helpers do not exist.

**Step 3: Write the minimal implementation**

- Expose projection-state read/update helpers in the engine.
- Add admin routes for journal and projection state.
- Keep these endpoints read-only; never call mutating prompt paths from admin parity/debug.

```ts
app.get('/admin/memory/projection-state', async (c) => {
  return c.json({
    status: 'ok',
    projection_state: await engine.listMemoryProjectionState(/* scope */),
  });
});
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-projection-state.test.ts
pnpm typecheck
```

Expected: PASS with admin-only visibility in place.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-engine.ts src/server/routes/admin.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-projection-state.test.ts
git commit -m "feat: expose memory journal and projection state admin endpoints"
```

### Task 5: Build Query-Aware Layered Selector and Formatter

**Files:**
- Modify: `src/memory/types.ts`
- Modify: `src/memory/store.ts`
- Test: `src/memory/__tests__/store.test.ts`
- Create: `src/memory/__tests__/layered-context.test.ts`

**Step 1: Write the failing selector/formatter tests**

Cover:
- `query_text`-aware lexical ranking
- no-`query_text` recency/salience degradation
- no side effects in the layered read-only path

```ts
expect(
  getLayeredMemoryContext({
    query_text: 'coffee reminder',
    sources,
  }).relevant_episodes.episodes[0]?.summary,
).toContain('coffee');
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/memory/__tests__/store.test.ts src/memory/__tests__/layered-context.test.ts
```

Expected: FAIL because `LayeredMemoryContextInput`, selector sources, and formatter do not exist yet.

**Step 3: Write the minimal implementation**

- Add types:
  - `LayeredMemoryContextInput`
  - `LayeredMemorySelectorSources`
  - `LayeredMemoryContext`
- Implement:
  - `getLayeredMemoryContext(input, sources)`
  - `formatLayeredMemoryContext(context)`
  - a read-only legacy formatter path for parity

```ts
export interface LayeredMemorySelectorSources {
  facts: FactMemory[];
  episodes: EpisodeMemory[];
  affective: AffectiveTraceMemory[];
  commitments: CommitmentMemory[];
  recent_signals: Array<{ summary: string; source_event_id?: string; occurred_at?: string }>;
}
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/memory/__tests__/store.test.ts src/memory/__tests__/layered-context.test.ts
pnpm typecheck
```

Expected: PASS, with clear separation between selector and formatter.

**Step 5: Commit**

```bash
git add src/memory/types.ts src/memory/store.ts src/memory/__tests__/store.test.ts src/memory/__tests__/layered-context.test.ts
git commit -m "feat: add query-aware layered memory selector and formatter"
```

### Task 6: Wire Layered Retrieval Through the PG Adapter and Pipeline Flag

**Files:**
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/coordinator/pipeline.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-behavior.test.ts`
- Test: `src/__tests__/api-v1-routes.test.ts`

**Step 1: Write the failing integration tests**

Cover:
- `query_text` is threaded from the current user turn
- PG adapter builds `LayeredMemorySelectorSources`
- feature flag fallback returns the legacy formatter output on error

```ts
expect(getLayeredMemoryContextMock).toHaveBeenCalledWith(
  expect.objectContaining({ query_text: '用户喜欢什么咖啡？' }),
  expect.any(Object),
);
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/__tests__/api-v1-routes.test.ts
```

Expected: FAIL because the engine still calls the flat `getPromptContext()` path only.

**Step 3: Write the minimal implementation**

- Add PG-layer helper to assemble selector sources from structured memory plus recent journal signals.
- Add engine method `getLayeredMemoryContext(input)`.
- Feature-flag the pipeline:
  - enabled -> layered selector + formatter
  - failure -> legacy formatter

```ts
const memoryContext = this.config.memory_v2_layered_enabled
  ? await this.structuredMemoryStore?.getLayeredPromptContext({
      query_text: event.content,
      fact_limit: this.config.memory_limits?.facts,
      episode_limit: this.config.memory_limits?.episodes,
      affective_limit: this.config.memory_limits?.affective,
      commitment_limit: this.config.memory_limits?.commitments,
    })
  : this.structuredMemoryStore?.getPromptContext(/* existing limits */);
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/__tests__/api-v1-routes.test.ts
pnpm typecheck
```

Expected: PASS, including the fallback path.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-memory-pg.ts src/storage/pg/clawti-engine.ts src/coordinator/pipeline.ts src/storage/pg/__tests__/clawti-memory-pg-private-scope.test.ts src/storage/pg/__tests__/clawti-engine-behavior.test.ts src/__tests__/api-v1-routes.test.ts
git commit -m "feat: wire layered memory retrieval behind feature flag"
```

### Task 7: Add Read-Only Parity and Layers Admin Endpoints

**Files:**
- Modify: `src/server/routes/admin.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Test: `src/server/routes/__tests__/admin.test.ts`

**Step 1: Write the failing admin parity tests**

Cover:
- `GET /admin/memory/layers`
- `GET /admin/memory/parity`
- read-only parity path does not mutate `last_recalled_at`

```ts
expect(body.old_output).toContain('Companion Memory Snapshot');
expect(body.new_output).toContain('Immediate State');
expect(body.side_effects).toEqual({ mark_episode_recalled: false });
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/server/routes/__tests__/admin.test.ts
```

Expected: FAIL because the admin routes do not exist yet.

**Step 3: Write the minimal implementation**

- Add read-only engine helpers:
  - `getLegacyMemoryContextReadonly(...)`
  - `getLayeredMemoryContextReadonly(...)`
- Add admin endpoints returning both outputs and selection metadata.

```ts
app.get('/admin/memory/parity', async (c) => {
  return c.json({
    status: 'ok',
    old_output,
    new_output,
    sources,
    side_effects: { mark_episode_recalled: false },
  });
});
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/server/routes/__tests__/admin.test.ts
pnpm typecheck
```

Expected: PASS with explicit non-mutating behavior.

**Step 5: Commit**

```bash
git add src/server/routes/admin.ts src/storage/pg/clawti-engine.ts src/server/routes/__tests__/admin.test.ts
git commit -m "feat: add read-only memory layers and parity admin routes"
```

### Task 8: Add Atomic Fact Schema and Projector

**Files:**
- Create: `migrations/009_memory_atomic_facts.sql`
- Modify: `src/memory/types.ts`
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts`

**Step 1: Write the failing projector tests**

Cover:
- projection key stability
- precedence by `source_class`
- replay idempotency

```ts
expect(projectAtomicFacts(events)).toEqual([
  expect.objectContaining({
    projection_key: 'ws-1:atomic-facts:event-1:0',
    fact_text: 'user likes coffee',
    source_event_id: 'event-1',
  }),
]);
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts
```

Expected: FAIL because the schema and projector do not exist.

**Step 3: Write the minimal implementation**

- Add `009_memory_atomic_facts.sql`
- Add `AtomicFactRecord` type
- Implement projector helpers that:
  - normalize claims
  - choose canonical source by `source_class`
  - upsert by `projection_key`

```ts
const projectionKey = [
  scopeKey,
  'atomic-facts',
  event.id,
  ordinal,
].join(':');
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts
pnpm typecheck
```

Expected: PASS with replay-safe upsert semantics.

**Step 5: Commit**

```bash
git add migrations/009_memory_atomic_facts.sql src/memory/types.ts src/storage/pg/clawti-memory-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts
git commit -m "feat: add atomic fact projector and schema"
```

### Task 9: Add Foresight Schema and Projector

**Files:**
- Create: `migrations/010_memory_foresight.sql`
- Modify: `src/memory/types.ts`
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-foresight.test.ts`

**Step 1: Write the failing foresight tests**

Cover:
- `due_commitment` linkage
- update vs supersede rules
- fulfillment/expiry behavior

```ts
expect(records[0]).toMatchObject({
  foresight_type: 'due_commitment',
  linked_commitment_id: 7,
  status: 'open',
});
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-foresight.test.ts
```

Expected: FAIL because foresight schema and projector logic do not exist.

**Step 3: Write the minimal implementation**

- Add `010_memory_foresight.sql`
- Add `ForesightRecord` type
- Implement projector logic that:
  - derives from commitment state changes and explicit plan/follow-up signals
  - updates in-place for equivalent normalized claims
  - supersedes when `foresight_type`, normalized claim, or `linked_commitment_id` changes

```ts
if (sameNormalizedClaim && sameType && sameLinkedCommitment) {
  return updateExistingForesight(record, patch);
}
return supersedeForesight(existing, next);
```

**Step 4: Run tests**

Run:

```bash
pnpm vitest run src/storage/pg/__tests__/clawti-memory-foresight.test.ts
pnpm typecheck
```

Expected: PASS with stable update/supersede behavior.

**Step 5: Commit**

```bash
git add migrations/010_memory_foresight.sql src/memory/types.ts src/storage/pg/clawti-memory-pg.ts src/storage/pg/clawti-engine.ts src/storage/pg/__tests__/clawti-memory-foresight.test.ts
git commit -m "feat: add foresight projector and schema"
```

### Task 10: Integrate Atomic Facts and Foresight Into Layered Retrieval

**Files:**
- Modify: `src/memory/store.ts`
- Modify: `src/storage/pg/clawti-memory-pg.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/routes/admin.ts`
- Test: `src/memory/__tests__/layered-context.test.ts`
- Test: `src/server/routes/__tests__/admin.test.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts`
- Test: `src/storage/pg/__tests__/clawti-memory-foresight.test.ts`

**Step 1: Write the failing integration tests**

Cover:
- atomic facts participate in exact recall
- foresight appears only in future context / hints
- per-layer budget protects prompt size

```ts
expect(rendered).toContain('Future Context');
expect(rendered).toContain('project report due tomorrow');
expect(rendered).not.toContain('evidence:');
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/memory/__tests__/layered-context.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts src/storage/pg/__tests__/clawti-memory-foresight.test.ts
```

Expected: FAIL because the selector sources are not consuming derived records yet.

**Step 3: Write the minimal implementation**

- Extend `LayeredMemorySelectorSources` assembly to include:
  - `atomic_facts`
  - `foresight`
- Keep the user-facing formatter conservative:
  - facts/episodes/commitments stay compact
  - atomic facts are tightly budgeted
  - evidence remains admin/debug only

```ts
const futureHints = sources.foresight
  ?.filter((item) => item.status === 'open')
  .slice(0, futureLimit)
  .map((item) => item.summary) ?? [];
```

**Step 4: Run tests and release gate**

Run:

```bash
pnpm vitest run src/memory/__tests__/layered-context.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts src/storage/pg/__tests__/clawti-memory-foresight.test.ts src/__tests__/api-v1-routes.test.ts
pnpm typecheck
npm run verify:soulvai2:release-gate
```

Expected: PASS for test suites; release gate remains green.

**Step 5: Commit**

```bash
git add src/memory/store.ts src/storage/pg/clawti-memory-pg.ts src/storage/pg/clawti-engine.ts src/server/routes/admin.ts src/memory/__tests__/layered-context.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts src/storage/pg/__tests__/clawti-memory-foresight.test.ts
git commit -m "feat: integrate atomic facts and foresight into layered retrieval"
```

### Task 11: Final Rollout Guardrails and Regression Sweep

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `docs/plans/2026-03-24-memory-v2-design.md` (only if implementation reveals required corrections)
- Test: `src/__tests__/api-v1-routes.test.ts`
- Test: `src/server/routes/__tests__/admin.test.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-concurrency.test.ts`

**Step 1: Write the failing regression / fallback tests**

Cover:
- layered-path failure falls back to legacy formatter
- projector failure marks projection state error but does not block chat
- parity path never falls through to a mutating read

```ts
expect(reply).toContain('Companion Memory Snapshot');
expect(projectionState.status).toBe('error');
expect(markEpisodeRecalledSpy).not.toHaveBeenCalled();
```

**Step 2: Run the failing tests**

Run:

```bash
pnpm vitest run src/__tests__/api-v1-routes.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
```

Expected: FAIL until the fallback/error surfacing behavior is fully wired.

**Step 3: Write the minimal implementation**

- Harden engine fallback behavior.
- Ensure projection-state error marking is explicit.
- Ensure parity/admin endpoints never call mutating prompt paths.

```ts
try {
  return await this.getLayeredMemoryContext(input);
} catch (error) {
  await this.markProjectionStateError(scope, 'layered_context', error);
  return this.getLegacyMemoryContextReadonly(input);
}
```

**Step 4: Run the full regression sweep**

Run:

```bash
pnpm vitest run src/__tests__/api-v1-routes.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts src/storage/pg/__tests__/clawti-memory-journal-pg.test.ts src/storage/pg/__tests__/clawti-memory-atomic-facts.test.ts src/storage/pg/__tests__/clawti-memory-foresight.test.ts src/memory/__tests__/store.test.ts src/memory/__tests__/layered-context.test.ts
pnpm typecheck
npm run verify:soulvai2:release-gate
```

Expected: PASS across route, storage, selector, projector, concurrency, and release-gate checks.

**Step 5: Commit**

```bash
git add src/storage/pg/clawti-engine.ts src/coordinator/pipeline.ts src/__tests__/api-v1-routes.test.ts src/server/routes/__tests__/admin.test.ts src/storage/pg/__tests__/clawti-engine-concurrency.test.ts
git commit -m "chore: finalize memory v2 rollout guardrails"
```

## Notes for Execution

- Execute this plan in a dedicated worktree before touching code. The current workspace is already dirty.
- Keep each task small and reviewable; do not batch Tasks 1-11 into one large commit.
- Prefer new focused Vitest files for journal/projector logic rather than overloading unrelated route suites.
- Preserve the current public API contract until the Phase 3+ admin-only parity surfaces are stable.

## Suggested Commit Sequence

1. `fix: thread private scope through commitment routes`
2. `feat: add memory turn journal schema and pg helpers`
3. `feat: emit scoped memory journal events`
4. `feat: expose memory journal and projection state admin endpoints`
5. `feat: add query-aware layered memory selector and formatter`
6. `feat: wire layered memory retrieval behind feature flag`
7. `feat: add read-only memory layers and parity admin routes`
8. `feat: add atomic fact projector and schema`
9. `feat: add foresight projector and schema`
10. `feat: integrate atomic facts and foresight into layered retrieval`
11. `chore: finalize memory v2 rollout guardrails`

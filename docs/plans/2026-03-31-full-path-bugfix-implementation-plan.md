# Full-Path Bug Fix and Debt Resolution Implementation Plan

Date: 2026-03-31
Source: `docs/full-path-variable-audit-v4-integrated.md` (canonical), `docs/full-path-variable-audit-v3-corrected.md`, `docs/spec-implementation-status-and-bugs.md`

---

## Requirements Restatement

This plan addresses all 15 items from the v4 "Final Bug and Debt Sequence" plus the full "Integrated TODO List". The work spans two repos:

- `alan-bot-service`: main branch (via `.worktrees/main-control`)
- `soulvai2`: `codex/soulvai-integration` branch

Each task is repo-scoped. No cross-repo atomic commits.

## Constraints

1. The P0 architecture decision (upgrade `primary` or promote `canary`) must be documented FIRST before any implementation work.
2. PG adapter parity is the most critical code change.
3. soulvai2 doc corrections are P0 — they currently mislead future audits.
4. Tasks must be independently consistent within their repo.
5. Tests must accompany every code change.

## Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| Architecture decision blocks all P0-P1 work | HIGH | Phase 0 is decision-only; no code changes until decided |
| PG adapter parity breaks existing behavior | HIGH | Gate behind `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` (already exists, default false) |
| Removing dead fields breaks CardData/RuntimeState serialization | MEDIUM | Only remove fields after confirming no external consumer reads them |
| Limited(canary) promotion may regress chat quality | MEDIUM | Run full regression suite before switching |
| soulvai2 doc corrections may conflict with other agents' work | LOW | Read current file state before editing |

## Estimated Complexity

- Phase 0 (Decision): Low — docs only
- Phase 1 (P0 fixes): High — PG adapter parity is the largest single change
- Phase 2 (P1 cleanup): Medium — mostly removal or small wiring
- Phase 3 (P2 decisions): Medium — product decisions + planner rules
- Phase 4 (P3 cleanup): Low — dead code removal

---

## Phase 0: Architecture Decision (MUST COME FIRST)

### Task 0.1: Document the canonical production behavior path

**Repo**: alan-bot-service
**Files**: Create `docs/decisions/2026-03-31-canonical-behavior-path.md`

**Decision required**: Should production:
- (A) Upgrade `Full(primary)` to include planner + state settlement, OR
- (B) Promote `Limited(canary)` as the canonical product path?

**Decision inputs**:
- `Full(primary)` is the repo-shipped env mode
- `Limited(canary)` matches the behavior-engine spec most closely
- `Full(primary)` currently has partial state evolution via public-life bridge only
- `Limited(canary)` has the complete spec-aligned lifecycle

**This task produces a decision document, not code.**

The decision determines whether Phase 1 and 2 tasks focus on upgrading `primary` or hardening `canary`.

**Verify**: Document exists and clearly states the chosen path with rationale.

---

## Phase 1: P0 Bug Fixes

### Task 1.1: Add PG adapter behavior context parity

**Repo**: alan-bot-service
**Bug**: v4 #1 — `clawti-engine.ts` lacks `buildFullPathContextSnapshot` + `buildBehaviorRuntimePromptContext`
**Files**:
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/coordinator/full-path-context.ts` (if interface changes needed)
- Create: `src/storage/pg/__tests__/clawti-engine-behavior-context.test.ts`

**Step 1**: Write failing test that asserts `enrichedEvent.metadata.__behavior_runtime_context` is set when:
- `kernelEntry.entry_mode === 'full'`
- `tracePreEventState` is available

**Step 2**: In `clawti-engine.ts`, after `tracePreEventState` is captured (around line 1537-1543), add the same logic that `engine.ts:852-872` has:
```ts
if (kernelEntry.entry_mode === 'full' && tracePreEventState) {
  const requestOverlay = event.metadata?.request_behavior_overlay as Record<string, unknown> | undefined;
  const snapshot = buildFullPathContextSnapshot({
    requestOverlay: requestOverlay ? { ... } : undefined,
    runtimeState: tracePreEventState as RuntimeState,
  });
  const behaviorRuntimeContext = buildBehaviorRuntimePromptContext(
    snapshot,
    (config.character_language ?? 'en') as 'zh' | 'en' | 'ja',
  );
  enrichedEvent.metadata = {
    ...enrichedEvent.metadata,
    __behavior_runtime_context: behaviorRuntimeContext,
    __full_path_context_snapshot: snapshot,
  };
}
```

**Step 3**: Also add `fullPathEvidence` capture in the post-pipeline section (mirroring `engine.ts:1557-1593`).

**Step 4**: Verify:
```bash
pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-behavior-context.test.ts
pnpm exec tsc --noEmit
```

**Gate**: This is protected by `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` in `pipeline.ts:925`. Even after parity is built, prompt injection only activates when gate is true.

---

### Task 1.2: Correct soulvai2 docs that falsely claim PG parity

**Repo**: soulvai2
**Bug**: v4 #3 — `INTEGRATION-GUIDE.md:64-67` and `ARCHITECTURE.md:117-121` claim PG parity exists
**Files**:
- Modify: `INTEGRATION-GUIDE.md`
- Modify: `ARCHITECTURE.md`

**Step 1**: In `INTEGRATION-GUIDE.md:64-66`, replace the false claim about `installed_skills` and `active_scenario` already entering PG full-path `behaviorRuntimeContext` with:

> `installed_skills` and `active_scenario` are currently transported in `request_behavior_overlay` but NOT consumed by the PG adapter in any runtime path. They appear only in trace evidence. PG full-path behavior context parity is pending.

**Step 2**: In `ARCHITECTURE.md:120`, replace the claim about PG adapter building behavior context with:

> The PG adapter (`clawti-engine.ts`) does NOT currently build `__behavior_runtime_context` or `FullPathContextSnapshot`. This parity is pending. The non-PG host (`engine.ts`) has this capability.

**Step 3**: Verify docs are consistent with code reality.

---

### Task 1.3: Document that `primary` relies on public-life bridge for partial state evolution

**Repo**: alan-bot-service
**Bug**: v4 #7 (moved to P0 from P1 because it's a correctness issue in docs)
**Files**:
- Modify: `docs/ARCHITECTURE.md`

**Step 1**: Add a section explaining:
- `Full(primary)` does NOT run the spec-aligned kernel lifecycle
- It DOES perform partial post-reply state updates through the public-life bridge when side effects are allowed
- This is NOT equivalent to the spec's intended behavior pipeline

**Verify**: Architecture doc accurately describes the current mode split.

---

## Phase 2: P1 Fixes (After Phase 0 decision)

### Task 2.1: Implement the Phase 0 decision

**Repo**: alan-bot-service
**Bug**: v4 #2, #4
**Depends on**: Task 0.1 decision

**If decision = upgrade `primary`**:
- Files: `src/storage/pg/clawti-engine.ts`, `src/coordinator/pipeline.ts`
- Add state lifecycle (time-sync + event-processor + threshold refresh) to the `Full(primary)` code path
- This is a large change and should be its own sub-plan

**If decision = promote `canary`**:
- Files: `.env.local`, `.env.server`, regression scripts
- Switch `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE` from `primary` to `canary`
- Run full regression suite: `pnpm regression:chat`, `pnpm regression:gifts`, `pnpm regression:public`
- Verify limited S2 quality is acceptable for production

**Verify**: Whichever path is chosen, regression suite passes.

---

### Task 2.2: Remove `xp` from runtime overlay

**Repo**: alan-bot-service
**Bug**: v4 #6
**Files**:
- Modify: `src/coordinator/pipeline.ts` (remove xp read at line ~216)

**Also in soulvai2** (separate commit):
- Modify: `src/lib/vibe-chat-runtime-context.ts` (stop sending xp in relationship_context)

**Step 1**: Grep for `xp` consumers in alan-bot-service — confirm none exist beyond the dead read.
**Step 2**: Remove the dead read from `buildRelationshipRuntimeContext`.
**Step 3**: In soulvai2, remove `xp` from the `relationship_context` object (keep in `request_behavior_overlay` for trace if desired).

**Verify**: `pnpm exec tsc --noEmit` in both repos.

---

### Task 2.3: Resolve `installed_skills` / `active_scenario` transport cost

**Repo**: soulvai2
**Bug**: v4 #5
**Files**:
- Modify: `src/app/api/vibe/agents/[id]/chat/route.ts`

**Decision**: Since no PG consumer exists yet, the per-turn DB queries for `vibeCharacterSkill` and `vibeActiveScenario` are wasted work.

**Option A** (recommended): Keep the queries but move them behind a feature flag or lazy evaluation that only executes when the consumer exists.
**Option B**: Remove the queries entirely until a consumer is built.

**Step 1**: Add a config check or lazy gate around the skill/scenario DB queries.
**Step 2**: The data can still be sent in `request_behavior_overlay` for trace purposes without the per-turn DB hit (use cached/default values).

**Verify**: Chat regression still passes.

---

## Phase 3: P2 Product Decisions

### Task 3.1: Decide cognitive_modifiers reply grounding

**Repo**: alan-bot-service
**Bug**: v4 #8
**Files**: Create `docs/decisions/2026-03-31-cognitive-modifiers-reply-grounding.md`

**Decision required**: Should `cognitive_modifiers[*]` be:
- (A) Fed into S1 context and/or S2 prompt as structured input, OR
- (B) Remain state-only (time-sync maintenance) with no direct reply influence?

**If (A)**: Add cognitive_modifiers summary to `buildBehaviorRuntimePromptContext` output. Already partially done by another agent (tests reference it).
**If (B)**: Document as intentionally state-only. No code change.

---

### Task 3.2: Wire `trigger_protest` / `trigger_closure` into planner or demote

**Repo**: alan-bot-service
**Bug**: v4 #9
**Files**:
- Modify: `src/behavior/planner/index.ts` (if wiring)
- OR modify: `src/behavior/state/threshold-overrides.ts` (if demoting — add comments)

**If wiring**: Add planner rules that gate protest-bid and closure-bid act types behind `trigger_protest` / `trigger_closure` threshold values, similar to how `trigger_initiative` gates outing offers and `trigger_repair` gates repair rules.

**If demoting**: Add explicit comments that these are audit-only values with no act-rule consumer. Remove from regression expectations if any.

**Verify**: `pnpm exec vitest run src/behavior/planner/__tests__/planner.test.ts`

---

### Task 3.3: Clean up personality profile dead fields

**Repo**: alan-bot-service
**Bug**: v4 #10
**Files**:
- Modify: `src/behavior/state/types.ts`
- Modify: `src/behavior/state/bootstrap-from-package.ts`
- Modify: `src/character-compilation/` (if removing from compilation)

**For `initiative`, `attachment_need`, `conflict_reactivity`**:

**Option A** (recommended): Keep in schema but add `@deprecated` JSDoc comments explaining they have no runtime consumer. Do not remove from RuntimeState to avoid migration headaches.

**Option B**: Add actual consumers (requires product design for what these should do).

**Verify**: `pnpm exec tsc --noEmit`

---

### Task 3.4: Spec gap tracking for tool/media/plaza

**Repo**: alan-bot-service
**Bug**: v4 #11
**Files**: Create `docs/plans/2026-03-31-spec-gap-tracking.md`

No code changes. Document the remaining spec gaps:
- General tool orchestration (§8.5) — schema exists, execution limited to photo regen
- Media payload delivery (§8.5) — schema exists, no general media attachment
- Plaza topology (§14.6) — zero implementation

Each gap should have: current state, required spec behavior, estimated effort, proposed timeline.

---

## Phase 4: P3 Cleanup

### Task 4.1: Document `card_data.behavior_profile` as metadata-only

**Repo**: alan-bot-service
**Bug**: v4 #12
**Files**:
- Modify: `src/card-import/mapper.ts` (add comment at field definition)

Add JSDoc: `/** @deprecated Metadata-only — not consumed by Pipeline.run or limited kernel. Behavior routing uses WI entries + modified PHI instead. */`

---

### Task 4.2: Quarantine `power_dynamic`

**Repo**: alan-bot-service
**Bug**: v4 #13
**Files**:
- Modify: `src/behavior/state/types.ts` (add JSDoc deprecation)

Add JSDoc: `/** @deprecated Dead-exposed — present in schema but no intentional planner or state-machine consumer. Phase 2+ future use. */`

---

### Task 4.3: Simplify custom_deltas clamp path

**Repo**: alan-bot-service
**Bug**: v4 #14
**Files**:
- Modify: `src/coordinator/system1/client.ts` (remove redundant ±0.5 clamp)
- OR modify: `src/coordinator/pipeline.ts` (remove redundant ±0.3 re-clamp)

**Recommended**: Remove the ±0.5 clamp in `system1/client.ts` since `pipeline.ts` already enforces ±0.3.

**Verify**: `pnpm exec vitest run src/coordinator/system1/`

---

### Task 4.4: Document `fact_sync` and `monetization_event` as partial

**Repo**: alan-bot-service
**Bug**: v4 #15
**Files**: Add to `docs/plans/2026-03-31-spec-gap-tracking.md` (from Task 3.4)

Document that these trigger types are accepted by entry-guard but have no dedicated handler pipeline beyond trigger acceptance.

---

## Execution Order

```
Phase 0 (Decision — no code)
  └── Task 0.1: Architecture decision document
       │
Phase 1 (P0 — can start in parallel after 0.1)
  ├── Task 1.1: PG adapter parity (alan-bot-service) [CRITICAL]
  ├── Task 1.2: soulvai2 doc corrections (soulvai2)
  └── Task 1.3: Architecture doc update (alan-bot-service)
       │
Phase 2 (P1 — depends on Phase 0 decision + Phase 1)
  ├── Task 2.1: Implement Phase 0 decision (alan-bot-service) [LARGEST]
  ├── Task 2.2: Remove xp (both repos, separate commits)
  └── Task 2.3: Resolve installed_skills/active_scenario (soulvai2)
       │
Phase 3 (P2 — can proceed independently)
  ├── Task 3.1: cognitive_modifiers decision doc
  ├── Task 3.2: trigger_protest/closure wiring or demotion
  ├── Task 3.3: personality profile cleanup
  └── Task 3.4: spec gap tracking doc
       │
Phase 4 (P3 — lowest priority, safe anytime)
  ├── Task 4.1: behavior_profile deprecation comment
  ├── Task 4.2: power_dynamic deprecation comment
  ├── Task 4.3: custom_deltas clamp simplification
  └── Task 4.4: fact_sync/monetization_event documentation
```

## Commit Strategy

- Phase 0: 1 commit (docs-only)
- Phase 1: 3 commits (1 per task, repo-scoped)
- Phase 2: 3-4 commits (task 2.2 has 2 repo-scoped commits)
- Phase 3: 2-3 commits (decisions + code)
- Phase 4: 1-2 commits (cleanup batch)

Total: ~12-15 commits across both repos.

## Success Criteria

After all phases:
1. PG adapter builds and injects `behaviorRuntimeContext` when gate is enabled
2. soulvai2 docs accurately describe current implementation state
3. Architecture decision is documented and implemented
4. All dead/carried variables are either wired, removed, or explicitly deprecated
5. All regression suites pass
6. v4 audit's 15 items are all resolved or explicitly deferred with documentation

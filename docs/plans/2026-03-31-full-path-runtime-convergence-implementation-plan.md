# Full-Path Runtime Convergence Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make the real production `soulvai2` full chat path correctly consume the intended runtime variables without changing product-chain semantics or relying on limited-entry as a hidden safety path.

**Architecture:** Keep production normal chat on the current `full path`, but add a disciplined `full-path runtime contract adapter` inside `alan-bot-service` that converts request-scoped and card-scoped runtime inputs into real execution knobs. This plan is intentionally `alan-only`; display/reveal/timestamp work belongs to a separate product-surface plan.

**Tech Stack:** TypeScript, Hono, Vitest, PostgreSQL, Alan coordinator pipeline, PG-backed profile/materialization adapter

---

### Task 1: Canonicalize the Audit and Scope

**Files:**
- Modify: `docs/plans/2026-03-31-full-path-variable-utilization-audit.md`

**Step 1: Keep the audit canonical in `alan-bot-service`**

- The audit lives only here.
- If any copy exists in `soulvai2`, replace it with a pointer or delete it later.

**Step 2: Keep the audit focused**

- Do not include display/reveal/timestamp issues in the variable-utilization matrix.
- Keep the audit strictly about variable production, storage, and consumption in production `full path`.

**Step 3: Verify the existing file/line evidence and refresh it after implementation**

- Keep real file/line references in the audit.
- After Tasks 2 and 3 modify the cited files, refresh stale line references before closing the batch.

**Step 4: Verify**

Manual check:
- audit contains explicit line references for every “used” or “partially used” claim

### Task 2: Add a Gated Full-Path Behavior Context Adapter

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/full-path-context.ts`
- Modify: `src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts`
- Modify: `src/server/__tests__/engine-full-path-variable-consumption.test.ts`
- Modify: `src/types/actions.ts` (add `full_path_behavior_context_view` to AlanConfig)
- Modify: `src/server/config.ts` (parse ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW env)

**Step 1: Introduce an env gate**

Add a feature flag such as:

```text
ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true
```

The new full-path behavior-context adapter must be:
- enabled only when this flag is on
- fully bypassable without code revert

Default:

- `false`

Rationale:

- production behavior must remain unchanged until the adapter is explicitly enabled
- rollback must be possible by config flip, not by immediate git revert

**Step 2: Use one canonical prose block, not a second competing context block**

Do **not** dump raw JSON blobs like:

```text
relationship_profile: {...}
personality_profile: {...}
```

Instead:

- extend the existing full-path runtime contract block
- keep it as one compact prose-like execution contract
- do not introduce a second parallel behavior-context block beside the existing one

Example target shape:

```text
Turn Runtime Contract:
- Relationship stage: early contact, no active warmth boost.
- Tone guard: ordinary curiosity is not intimacy.
- Reply shape: answer first, stay within 1-2 short dialogue units.
- Question budget: 0-1 question maximum.
- Narration budget: at most 1 short narration beat.
- Delivery bias: restrained, compact, no layered branching.
```

Variable mapping for the first pass:

- `relationship_context.effective_level` + `relationship_context.warmth_boosted`
  -> `Relationship stage`
- `relationship_context.effective_level` + `emotion_dials.expressiveness`
  -> `Reply shape`
- `relationship_context.effective_level` + `emotion_dials.restraint`
  -> `Question budget`
- `relationship_context.effective_level` + `emotion_dials.restraint`
  -> `Narration budget`
- `emotion_dials.expressiveness` + `emotion_dials.restraint`
  -> `Delivery bias`

**Step 3: Limit first-pass inputs**

First-pass full-path convergence may use only variables already proven in the audit to be in-scope:

- request-scoped `relationship_context.*`
- request/card `emotion_dials.*`
- selected card/runtime inputs already present in `Pipeline`

Do **not** pull in unverified product-specific expansions like:

- `installed_skills`
- `active_scenario`

unless the chat path is first verified to have those available and product-approved.

**Step 4: Write failing source tests for the gate and block format before implementation**

**Files:**
- Modify: `src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts`
- Modify: `src/server/__tests__/engine-full-path-variable-consumption.test.ts`

Minimum assertions:

1. the runtime contract block is injected ahead of generic `system_prompt`
2. the block is omitted entirely when `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=false`
3. the block is present when `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true`
4. the block uses prose/budget lines rather than raw JSON dumps

These tests only cover:

- gate on/off behavior
- block placement
- block format

They do **not** yet prove variable-specific reach.

**Step 5: Implement minimal adapter skeleton**

Only after the failing tests are real:

- add the env-gated adapter
- extend the existing runtime-contract block rather than adding a second one
- keep the block in a budget-safe location with explicit priority

Placement rule:

- the gated behavior-context prose is injected into L3, alongside impulse, emotion narrative, and social context
- L1 already contains the existing Turn Runtime Contract; L3 carries the supplementary behavior runtime context
- this avoids crowding the L1 budget with conditional prose that may vary in length per turn

**Step 6: Keep product semantics unchanged**

Do **not**:
- switch production normal chat onto limited entry
- mute or degrade the normal chain into a fake preview mode
- remove expressive style wholesale

**Step 7: Verify**

Run:

```bash
pnpm exec tsx --test src/coordinator/pipeline-runtime-contract.source.test.ts src/coordinator/prompt-assembler.source.test.ts
pnpm exec tsc --noEmit
```

### Task 3: Prove Variable Reach With Deterministic Evidence

**Files:**
- Modify: `src/server/__tests__/engine-full-path-variable-consumption.test.ts`
- Modify: `src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts`

**Step 1: Write failing tests that assert on prompt/trace evidence**

Do **not** assert:

```ts
expect(low.reply).not.toEqual(high.reply)
```

Instead assert deterministic evidence such as:
- the assembled prompt contains the new behavior-context block
- the block reflects the provided runtime values
- trace or metrics show the gated adapter was active

Important:

- do not use `__state_override` in `engine.run()` metadata
- if a state override is required for an integration test, use the real `/api/v1/debug/state-override` path already exercised in `src/__tests__/api-v1-routes.test.ts:3681-3725`
- otherwise prefer a pure helper harness/source test over engine metadata tricks
- do not assume `traceWriter.getById()` is publicly accessible from engine instances; use a real trace retrieval path or an explicit test harness

**Step 2: Verify failures**

Run the smallest relevant subset and confirm the adapter is not yet represented in prompt/trace before implementation.

**Step 3: Implement variable-specific wiring**

Only after the failing test is real, wire the audited variables into the adapter semantics.

This step is distinct from Task 2:

- Task 2 implements the gated adapter skeleton + prose block
- Task 3 wires specific variables into that adapter and proves reach deterministically

**Step 4: Verify**

Run the same focused subset again and ensure:
- prompt content is correct
- trace evidence is correct
- no unrelated tests regress

Do **not** assert on LLM reply text equality/inequality for variable reach.

Upgrade rule for audit status:

A variable may move from `partial` to `full` only when all 3 are true:

1. it affects a deterministic execution branch or adapter computation in code
2. there is deterministic prompt/trace/source-test evidence that the value survives into the production main path
3. it is no longer only prompt-adjacent metadata with no execution consequence

### Task 4: Keep Segment Contract Separate

**Files:**
- No implementation in this plan

**Rule:**

Do not mix `display_segments` parsing work into this runtime-convergence plan.

That is a separate repair surface with:
- different root cause
- different ownership
- different regression strategy

If needed, create a separate plan for:
- backend segment contract
- frontend narration/dialogue fallback
- front-end reveal/timestamp UX

### Task 5: Repo-Scoped Commits Only

**Files:**
- No code changes required

**Rule:**

Every task in this plan must commit to `alan-bot-service` only.

Do **not** create tasks that require a paired `soulvai2` commit to be considered consistent.

Cross-repo work must be split into:
- one self-consistent `alan-bot-service` task
- one self-consistent `soulvai2` task

### Task 6: Verification and Rollback

**Files:**
- No code changes required

**Step 1: Verify with logs and non-stream probes**

Primary verification order:

1. production/server logs
2. direct `alan-bot-service` non-stream `/soulvai2/chat` evidence (`kernel_entry`, `planner_audit`, trace) — not the Next.js frontend route
3. stream/UI only after backend truth is clear

**Step 2: Rollback path**

If the adapter degrades quality or conflicts with existing prompt structure:
- set `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=false`
- verify behavior returns to prior baseline

Do not require git revert as the first rollback tool.

If the gate is later enabled in production:

- compare prompt/trace evidence before and after enablement
- do not ship without an explicit rollback note tied to the env flag

### Task 7: Commit Strategy

**Step 1: Commit in small repo-local batches**

Recommended split:

1. docs-only audit/plan cleanup
2. gated adapter plumbing
3. deterministic prompt/trace proof tests

**Step 2: Keep claims honest**

Do not claim:
- all runtime-state variables are now part of production full-path execution
- behavior-runtime and full-path have fully converged

Claim only:
- which audited variables are now verifiably live in `full path`
- which variables remain limited/runtime-only debt

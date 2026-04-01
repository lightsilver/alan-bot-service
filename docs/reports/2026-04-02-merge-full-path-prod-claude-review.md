# Merge-Full-Path-Prod Review Against Claude Summary

Date: 2026-04-02

Reviewed branch:
- `merge-full-path-prod`
- commit `2a8af90`

Historical note:
- This review was written against `merge-full-path-prod` at commit `2a8af90`.
- As of the current repo snapshot, `2a8af90` is already contained in `main`, so any "ahead of `main`" wording below should be read as point-in-time review context, not a permanent statement about today's branch topology.

Canonical comparison target:
- Claude's summary claiming only `installed_skills` and `active_scenario` are fully confirmed `LIVE`, with many other fields still `DEAD`, `PARTIAL`, or `AUDIT-ONLY`

## Short Answer

Claude's summary is partially correct, but materially too pessimistic for the current `merge-full-path-prod` code state.

The biggest overstatements are:

1. `xp` is **not removed** and **not dead** on this branch.
2. `trigger_protest` and `trigger_closure` are **not audit-only** anymore.
3. `card_data.behavior_profile` is **not import-only** anymore.
4. `attachment_need` and `conflict_reactivity` are **not computed-never-read** anymore.
5. `inhibition`, `boundary_sensitivity`, and `initiative` are no longer side-only; they are now prompt consumers on the main reply path.

## Corrected Field-by-Field Review

| Field | Claude Summary | Current Branch Reality | Evidence |
| --- | --- | --- | --- |
| `installed_skills` | `LIVE (prompt context)` | Correct | `src/coordinator/full-path-context.ts` emits installed-skill prompt lines |
| `active_scenario` | `LIVE (prompt context)` | Correct | `src/coordinator/full-path-context.ts` emits active-scenario prompt lines |
| `xp` | `DEAD` / `REMOVED` | Incorrect; still live | `src/coordinator/pipeline.ts` reads `xp`, derives `progressionTier`, and changes dialogue/question/narration budgets |
| `personality_profile.inhibition` | `PARTIAL (dispatch only)` | Too weak; now main-path prompt consumer | `src/coordinator/full-path-context.ts` injects inhibition guidance into prompt supplement |
| `personality_profile.expressivity` | `PARTIAL (prompt hint + dispatch)` | Borderline but stronger than stated | `src/coordinator/full-path-context.ts` injects expressivity guidance on primary path |
| `personality_profile.boundary_sensitivity` | `PARTIAL (dispatch only)` | Too weak; now main-path prompt consumer | `src/coordinator/full-path-context.ts` injects boundary-sensitivity guidance |
| `personality_profile.initiative` | `DEAD` | Incorrect; now main-path prompt consumer | `src/coordinator/full-path-context.ts` injects initiative guidance |
| `personality_profile.attachment_need` | `COMPUTED, NEVER READ` | Incorrect | `src/behavior/state/threshold-overrides.ts`, `src/behavior/time-sync/index.ts`, and `src/coordinator/full-path-context.ts` all read it |
| `personality_profile.conflict_reactivity` | `COMPUTED, NEVER READ` | Incorrect | `src/behavior/state/threshold-overrides.ts` and `src/coordinator/full-path-context.ts` read it |
| `threshold_overrides.trigger_protest` | `AUDIT-ONLY` | Incorrect | `src/behavior/planner/index.ts` reads `protestThresholdOverride(...)` in act rules |
| `threshold_overrides.trigger_closure` | `AUDIT-ONLY` | Incorrect | `src/behavior/planner/index.ts` reads `closureThresholdOverride(...)` in act rules |
| `relationship_profile.power_dynamic` | `READ-ONLY INVARIANT / NOT LIVE` | Too weak; prompt-consumed and planner-aware | `src/coordinator/full-path-context.ts` emits dominant/submissive guidance; `src/behavior/planner/index.ts` contains power-dynamic adjustment logic |
| `cognitive_modifiers[*]` | `"State-only"` | Too weak | proposals are applied in `src/behavior/delivery/commit.ts`; modifiers are surfaced in prompt context, and at least specific tags such as `feeling_ignored` are read back by planner logic |
| `card_data.behavior_profile` | `Import-only` | Incorrect | primary path injects behavior profile into L3 prompt; limited path also passes it into S2 |
| `cognitive_projection` | not emphasized / still weak | stronger than older audit | primary path injects cognitive projection into L3 prompt; limited path also passes it into S2 |

## Code Proof Notes

### 1. `xp` is still active on this branch

`src/coordinator/pipeline.ts` currently includes:

- `const xp = asNumber(relationship?.xp) ?? 0;`
- `const progressionTier = xp < 100 ? 'newcomer' : ...`
- `progressionTier` then changes:
  - `max_dialogue_units`
  - `max_questions`
  - `max_narration_beats`

So Claude's statement that `xp` is removed or dead does not match current branch code.

### 2. `trigger_protest` / `trigger_closure` are no longer just comments

`src/behavior/state/threshold-overrides.ts` still carries legacy comments in some histories, but current branch behavior must be judged by consumers, not comments.

Current consumers exist in `src/behavior/planner/index.ts`:

- `protestThresholdOverride(...)`
- `closureThresholdOverride(...)`

Those values are used in act-rule conditions.

### 3. `behavior_profile` and `cognitive_projection` are now on the primary path

Current branch primary prompt assembly includes:

- `behaviorProfileContext`
- `cognitiveProjectionContext`

wired in:

- `src/coordinator/pipeline.ts`
- `src/coordinator/prompt-assembler.ts`

Current branch limited S2 also includes:

- `behavior_profile`
- `cognitive_projection`

wired in:

- `src/storage/pg/clawti-engine.ts`
- `src/behavior/s2-execution/prompt.ts`

So these fields are no longer correctly described as import-only or non-consumed.

## Practical Interpretation

If `LIVE` is defined as:

- field is read from a real source
- field affects prompt, planner, or runtime calculation
- field is no longer merely stored in a snapshot

then Claude's "~38-40/51 LIVE" estimate is too low for `merge-full-path-prod`.

If `LIVE` is defined more narrowly as:

- must be planner-owned, strongly structured, and not merely prompt-guidance

then Claude's skepticism is understandable, but that is a stricter definition than the one used in the current audit/export workflow.

## Recommendation

For this branch, the safer wording is:

1. Claude correctly flagged that some fields are still weaker than fully planner-owned semantics.
2. Claude incorrectly downgraded several fields that are already real prompt/planner/runtime consumers in current code.
3. Any final claim should be based on the branch's actual runtime export and current tests, not on older v4-era classifications.

## Status At Review Time

What was true at review time for `merge-full-path-prod` / `2a8af90`:

1. The reviewed branch was materially ahead of the then-current `main` on the 51-field utilization problem.
2. The branch has real code for:
   - primary-path prompt consumption of more behavior-state fields
   - limited-path S2 threading for `behavior_profile` and `cognitive_projection`
   - planner consumption of `trigger_protest` / `trigger_closure`
   - runtime budgeting via `xp`
3. The branch passes the key spot-check verification run used for this review:
   - `pnpm exec vitest run src/coordinator/__tests__/full-path-context.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
   - `pnpm exec tsc --noEmit`
4. Claude's natural-language summary underestimates the branch, but his caution about "prompt-guidance is weaker than planner-owned control" remains valid as an architectural note.

What is true in the current repo snapshot:

1. `2a8af90` is already reachable from `main`.
2. The core correction in this review still holds: several fields Claude downgraded are real consumers in current code, but many of them are still weaker than planner-owned structured semantics.
3. This document should now be read primarily as a correction record and cleanup guide, not as a fresh branch-selection memo.

## Remaining Caveats

This review does **not** claim:

1. that every field is equally strong
2. that every field is planner-owned
3. that `merge-full-path-prod` has completely solved the larger `primary` vs `limited` architecture split

The fields are more fairly described as:

- strong live consumers in some cases
- prompt-guidance consumers in many cases
- limited-path stronger than primary-path in a few places

So the branch is good enough to merge if your goal is to move `main` materially closer to the full-path target, but it should not be oversold as "all semantic design debt is gone."

## TODO After Merge

If `merge-full-path-prod` is merged into `main`, the next cleanup pass should focus on:

1. Re-run the canonical verification set on `main`
   - re-run the spot-check suite used in this review:
     - `pnpm exec vitest run src/coordinator/__tests__/full-path-context.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`
     - `pnpm exec tsc --noEmit`
   - also run the repo release gate before treating the merge as production-ready:
     - `npm run verify:soulvai2:release-gate`
   - goal: verify both local code health and the repo's stated `soulvai2` release contract
2. Regenerate and review the canonical field matrix/export on `main` itself
   - regenerate the current field-utilization export and compare it against:
     - `reports/goal1-51-field-canonical-matrix-2026-04-01.{json,csv,md}`
     - `reports/full-path-field-utilization-2026-04-01.{json,csv,xml}`
   - confirm that the conclusions in this review still hold on merged `main`, not just on the branch snapshot
   - explicitly spot-check the fields corrected here:
     - `xp`
     - `trigger_protest`
     - `trigger_closure`
     - `behavior_profile`
     - `cognitive_projection`
     - `attachment_need`
     - `conflict_reactivity`
     - `power_dynamic`
     - `cognitive_modifiers[*]`
3. Re-run production-facing trace verification on `main`
   - cover authenticated `soulvai2` chat, not just local/unit evidence
   - inspect PG traces for:
     - `prompt_context.behavior_runtime_context`
     - `behavior_state_pre`
     - `behavior_state_post`
     - whether corrected fields appear in prompt/planner/runtime evidence as expected
   - if possible, mirror the evidence style of `docs/reports/2026-04-01-full-path-live-verification.md`
4. Clean up stale docs and historical claims
   - remove or update any docs that still describe:
     - `xp` as dead or removed
     - `trigger_protest` / `trigger_closure` as audit-only
     - `behavior_profile` as import-only
     - `attachment_need` / `conflict_reactivity` as computed-never-read
     - `power_dynamic` as dead-exposed without noting current prompt/planner consumers
   - when a claim is intentionally historical, label it as historical instead of leaving it as present-tense repo truth
5. Codify the `LIVE` rubric instead of re-litigating it ad hoc
   - current canonical export already counts prompt/runtime consumers as `LIVE`
   - document that explicitly in the audit docs so future reviews do not drift back to older stricter interpretations without saying so
   - if the team still wants more granularity, add a secondary tier such as:
     - `LIVE_PROMPT`
     - `LIVE_RUNTIME`
     - `LIVE_STRUCTURED`
   - keep the canonical top-line count stable unless the rubric is intentionally versioned
6. Tighten the wording around `cognitive_modifiers[*]`
   - keep saying they are no longer state-only
   - distinguish between:
     - generic prompt visibility for the modifier list
     - delivery-commit application of accepted proposals
     - planner consumption of specific tags (for example `feeling_ignored`) rather than all modifiers uniformly
   - this avoids overselling current semantics while preserving the real improvement
7. Continue the larger architecture convergence work
   - `primary` still is not identical to the spec-aligned limited lifecycle
   - the remaining work is less about "is there any consumer at all" and more about:
     - stronger planner-owned semantics on the repo-shipped primary path
     - less reliance on prompt prose for behavior-state grounding
     - continued convergence between primary-path execution and the spec-aligned limited lifecycle

## Merge Advice

Historical note:
- The guidance below reflects the decision context before `2a8af90` was included in `main`.
- Once `main` already contains that commit, this section should be treated as superseded merge history rather than current action advice.

For decision-making:

1. `merge-full-path-prod` is the right candidate branch to merge, not `codex/full-path-prod-verify`
2. `codex/full-path-prod-verify` should be treated as an intermediate base branch
3. after merging `merge-full-path-prod` into `main`, both intermediate branches can be evaluated for cleanup

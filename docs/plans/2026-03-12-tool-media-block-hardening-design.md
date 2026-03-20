Date: 2026-03-12

# Tool/Media Optional Block Hardening Design

## Goal

Harden the limited-path handling of Section 8 optional execution blocks at the planner, validation, and audit layers without building a real tool-execution or media-selection platform.

Scope for this phase:

1. `8.8` `tool_orchestration_blueprint`
2. `8.9` `media_payload_blueprint`
3. planner-shape normalization and validation
4. kernel audit / trace visibility
5. minimal runtime behavior only where the code already has a real seam

Out of scope for this phase:

1. executing tools on the limited path
2. selecting media from a real asset catalog
3. new delivery transports or client rendering contracts
4. new failure-policy nodes for tool/media execution

## 1. Current Implementation Audit

## 1.1 What exists now

Current planner shape in [index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/index.ts):

1. `ReplyBehaviorPlan` already includes both `tool_orchestration_blueprint` and `media_payload_blueprint`.
2. All current act builders emit both blocks.
3. In practice, all current builders default to:
   - `tool_orchestration_blueprint.tool_needed = false`
   - `media_payload_blueprint.enabled = false`

Current runtime usage:

1. S2 prompt assembly includes the raw full planner JSON and therefore sees both blocks indirectly.
2. S2 prompt also labels `Optional Execution Blocks`, but only foregrounds `outing_offer_blueprint`.
3. Delivery commit already derives an `artifact_bundle` from `media_payload_blueprint` through [types.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/artifacts/types.ts).
4. There is no corresponding tool runtime seam. `tool_orchestration_blueprint` is shape only today.

Current observability:

1. `kernel_entry` records act, rule, content frame, S2 outcome, failure policy, delivery, and ownership.
2. `kernel_entry` does not summarize tool/media blueprint intent.
3. trace patching mirrors `kernel_entry`, so the same visibility gap exists in replay/debug traces.

## 1.2 What is missing

Relative to spec Sections `8.8` and `8.9`, current code is still thin in four ways:

1. shape invariants are weak
   - there is no dedicated validation that `tool_needed = false` implies the rest of the tool block is inert
   - there is no dedicated validation that `media_payload_blueprint.enabled = false` implies inert media intent
2. planner output is not explicitly normalized against current limited-path capability reality
3. audit does not expose whether a tool/media block was requested, disabled, or staged
4. S2 sees the blocks only as incidental plan JSON, not as explicit highlighted execution context

## 2. Spec Requirements

## 2.1 Section 8.8 `tool_orchestration_blueprint`

Spec requires:

1. planner declares whether tool use is needed
2. tool intent is separated from text generation
3. the block is a structured orchestration request, not execution
4. `tool_family` is a controlled capability family, not raw vendor syntax
5. `blocking = true` means final text depends on tool completion

Implication for the limited path:

1. the planner shape must be internally coherent
2. the runtime must not silently pretend to support tool execution
3. audit should show when the planner requested a tool even if execution is unavailable

## 2.2 Section 8.9 `media_payload_blueprint`

Spec requires:

1. planner governs whether non-text media is attached
2. S2 must never emit media markup itself
3. media selection belongs to planner + delivery
4. if `enabled = false`, no media path should run
5. delivery should treat media as system-managed while presenting it as character-authored

Implication for the limited path:

1. planner shape must be coherent
2. media should remain outside S2 text generation
3. the existing artifact-bundle seam is a valid minimal runtime hook
4. audit should make media intent visible whether disabled or staged

## 3. Design Decision

Recommended approach:

1. keep `tool_orchestration_blueprint` shape-only
2. keep `media_payload_blueprint` execution limited to the existing `artifact_bundle` staging seam
3. add explicit planner-shape normalization and validation for both blocks
4. add explicit kernel audit summaries for both blocks
5. highlight both blocks explicitly in the S2 prompt rather than relying only on raw plan JSON

Why:

1. this matches current infrastructure reality
2. it closes the observability and contract gap without inventing fake execution
3. it preserves the separation the spec wants: planner intent vs runtime execution

Rejected approach:

1. add partial fake tool execution now
   - reject because there is no real limited-path tool subsystem to execute against
2. leave the blocks as raw plan-only fields
   - reject because audit/debug would remain incomplete and planner drift would stay hidden

## 4. Proposed Planner Hardening

## 4.1 Tool Blueprint Invariants

Add a small planner-shape validator for `tool_orchestration_blueprint`.

Required invariants:

1. if `tool_needed = false`:
   - `tool_family = null`
   - `goal_alignment = null`
   - `user_visible = false`
   - `blocking = false`
2. if `tool_needed = true`:
   - `tool_family` must be non-null and non-empty
   - `goal_alignment` must be non-null and non-empty
3. on the current limited path:
   - `blocking = true` is not runtime-supported and should be normalized away or rejected before execution

Minimal runtime truth for this phase:

1. current planners should continue to emit `tool_needed = false`
2. if a future builder or test emits `tool_needed = true`, the limited path should surface that as a planned-only unsupported request in audit, not attempt execution

## 4.2 Media Blueprint Invariants

Add a small planner-shape validator for `media_payload_blueprint`.

Required invariants:

1. if `enabled = false`:
   - `artifact_intent = "none"`
   - `caption_required = false`
   - `source_mode` and `artifact_type` may keep structural defaults, but must be treated as inert
2. if `enabled = true`:
   - `artifact_intent` must be non-empty and not `"none"`
   - `artifact_type` must be present
   - `delivery_presentation` must stay `in_character_message`
3. if `source_mode = "tool_result"`:
   - this is shape-only until tool execution exists
   - planner/audit should mark it as unresolved planned media, not executable media

## 4.3 Planner Output Contract

For this phase, do not teach current act builders to actively request tools or media.

Instead:

1. keep current builders defaulting to disabled/inert blocks
2. add centralized validation/normalization so future non-default emitters cannot drift silently
3. add tests proving every current builder emits coherent disabled tool/media blocks

## 5. Proposed Audit and Trace Hardening

## 5.1 Kernel Entry Additions

Extend `BehaviorKernelEntryAudit` with two optional summary blocks:

```ts
tool_blueprint_audit?: {
  requested: boolean;
  tool_family: string | null;
  goal_alignment: string | null;
  user_visible: boolean;
  blocking: boolean;
  execution_status: 'not_requested' | 'planned_only_unsupported';
}

media_blueprint_audit?: {
  enabled: boolean;
  artifact_type: 'image' | 'voice_note' | 'link' | null;
  source_mode: 'asset_library' | 'tool_result' | 'external_link' | null;
  artifact_intent: string | null;
  caption_required: boolean;
  execution_status: 'disabled' | 'planned_only' | 'artifact_bundle_staged';
}
```

Why separate blocks:

1. tool and media are parallel spec concepts
2. they have different runtime truth
3. the replay/debug question is usually “was tool/media requested?” not “what was the whole raw plan?”

## 5.2 Trace Surface

No new trace platform is needed.

Minimal change:

1. populate the new audit blocks into `result.kernel_entry`
2. let existing trace patching carry them automatically
3. assert in tests that both response payload and trace carry the same summary

## 5.3 Delivery / Artifact Audit

Keep delivery audit unchanged.

Reason:

1. `delivery_audit` already answers whether delivery was attempted/committed/dropped
2. media intent is separate from delivery success
3. `artifact_bundle` already exists as the concrete delivery payload surface

So the additional media truth should live in `media_blueprint_audit`, while `artifact_bundle` remains the concrete committed payload.

## 6. Minimal Runtime Behavior

## 6.1 Tool Block

Remain shape-only.

Runtime behavior for this phase:

1. no tool execution
2. no tool failure-policy expansion
3. no planner-to-tool orchestration handoff
4. audit may report `planned_only_unsupported` if a non-default tool block appears

## 6.2 Media Block

Keep the current minimal runtime behavior that already exists:

1. if `media_payload_blueprint.enabled = true`, delivery staging may produce an `artifact_bundle`
2. this is not “media selection intelligence”; it is only structured bundle projection

No new behavior in this phase:

1. no asset lookup
2. no tool-result media resolution
3. no alternate presentation modes

## 7. S2 Prompt Hardening

Current prompt already includes raw planner JSON, but that is not enough.

Add explicit highlighted prompt slots for:

1. `Tool Orchestration Blueprint`
2. `Media Payload Blueprint`

Rules to state explicitly:

1. tool blueprint is planner intent only; S2 must not narrate imaginary tool completion
2. media blueprint is delivery-managed; S2 must not emit attachment markup or refer to invisible unresolved media
3. if media is enabled, S2 may write the text/caption layer only within the planner constraints

This keeps S2 aligned with the shape contract without adding execution.

## 8. Files To Change In The Follow-up Implementation

Planner / validation:

1. [index.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/index.ts)
2. a small new planner block validator helper if cleaner than inlining
3. [planner.test.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/planner/__tests__/planner.test.ts)

Audit / trace:

1. [entry-guard.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/entry-guard.ts)
2. [behavior-kernel-audit-helpers.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/behavior-kernel-audit-helpers.ts)
3. [engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/server/engine.ts)
4. [clawti-engine.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/storage/pg/clawti-engine.ts)

Prompt:

1. [prompt.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/s2-execution/prompt.ts)
2. [prompt.test.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/s2-execution/__tests__/prompt.test.ts)

Media seam:

1. [types.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/artifacts/types.ts)
2. [artifact-delivery.test.ts](/media/jehuty/4A20C54820C53BA7/openclawVPS/alan/.worktrees/alan-behavior-mvp/src/behavior/artifacts/__tests__/artifact-delivery.test.ts)

## 9. Test Plan

Required tests:

1. all current planner builders emit coherent disabled tool/media blocks
2. invalid tool blueprint combinations fail normalization/assertion
3. invalid media blueprint combinations fail normalization/assertion
4. kernel entry on reactive success includes both audit blocks
5. trace payload mirrors both audit blocks
6. media-enabled plans produce `media_blueprint_audit.execution_status = artifact_bundle_staged` when an artifact bundle is built
7. tool-requested plans remain `planned_only_unsupported` and do not trigger new runtime execution

## 10. Scope Boundary

After this phase:

1. tool/media optional blocks will be structurally coherent
2. their limited-path intent will be visible in audit and trace
3. media will keep only the existing artifact-bundle projection behavior

After this phase, the following will still remain for later F2 work:

1. real tool orchestration runtime
2. media source resolution
3. delivery strategies that depend on tool/media completion
4. richer failure/recovery policy for actual tool/media execution

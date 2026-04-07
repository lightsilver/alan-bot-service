# LangAlpha Harness Adoption Execution Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Adopt the highest-leverage LangAlpha harness ideas into `alan-bot-service` without weakening the Alan kernel boundary or the glass-box trace contract.

**Architecture:** Keep every adoption in the wrapper/product shell unless there is already a canonical Alan-owned contract for it. Prompt and transport changes must preserve `display_segments`, `segments_complete`, `full_path_evidence`, and current PG-scope runtime semantics. Workspace and skills enhancements must remain execution/support infrastructure, not new truth sources.

**Tech Stack:** TypeScript, Hono routes, Next.js dashboard, Vitest, existing PG-backed `ClawtiEngine`, existing prompt assembler, existing SSE transport, existing repo skills.

---

## Preconditions

Read these before implementation:
- `docs/plans/2026-04-07-langalpha-harness-adoption-checklist.md`
- `docs/ARCHITECTURE.md`
- `docs/INTEGRATION-GUIDE.md`
- `docs/full-path-variable-audit-v4-integrated.md`

Guardrails:
- Do not turn wrapper/product concepts into peer kernels.
- Do not add any new truth source parallel to PG canonical state.
- Do not land runtime changes without trace-preservation tests.
- Do not widen `/api/v1` or legacy paths beyond current freeze scope.

## Task 1: Prompt Layering and Cache-Safe Runtime Context

**Business outcome:** lower repeated prompt cost, reduce prompt churn, and make future wrapper-only context additions safer.

**Files:**
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/engine.ts`
- Test: `src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts`
- Test: `src/coordinator/__tests__/explicit-segment-contract.test.ts`
- Test: `src/coordinator/prompt-assembler.source.test.ts`
- Create: `src/coordinator/__tests__/prompt-block-layering.test.ts`

**Step 1: Write the failing prompt layering test**

Create `src/coordinator/__tests__/prompt-block-layering.test.ts` with cases that assert:
- static card/system content stays in the first block
- runtime overlay content is appended after static prompt content
- changing time/user/request overlay changes only the dynamic block
- `display_segments` and transport-related text are unaffected by prompt block reordering

**Step 2: Run the new test to verify it fails**

Run:

```bash
npx vitest run src/coordinator/__tests__/prompt-block-layering.test.ts
```

Expected:
- FAIL because prompt layering helper does not exist yet

**Step 3: Add minimal prompt block model**

Implement the smallest possible abstraction inside `src/coordinator/prompt-assembler.ts` to separate:
- static prompt content
- dynamic runtime supplement content

Do not add any model-provider-specific cache API yet. First make the block boundary explicit in Alan-owned assembly code.

**Step 4: Thread the dynamic runtime supplement through the wrapper path**

Update `src/coordinator/pipeline.ts`, `src/storage/pg/clawti-engine.ts`, and `src/server/engine.ts` so that:
- time-like/request-like wrapper data is appended through the new dynamic supplement path
- existing `behaviorRuntimeContext` and other overlays keep their current semantics
- no new planner or delivery semantics are introduced

**Step 5: Run focused prompt and segment tests**

Run:

```bash
npx vitest run \
  src/coordinator/__tests__/prompt-block-layering.test.ts \
  src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts \
  src/coordinator/__tests__/explicit-segment-contract.test.ts \
  src/coordinator/prompt-assembler.source.test.ts
```

Expected:
- PASS
- no regressions in explicit segment contract behavior

**Step 6: Run trace-sensitive engine tests**

Run:

```bash
npx vitest run \
  src/server/__tests__/engine-full-path-trace.test.ts \
  src/server/__tests__/engine-behavior-runtime.test.ts \
  src/server/__tests__/engine-full-path-variable-consumption.test.ts
```

Expected:
- PASS
- `full_path_evidence`, overlay visibility, and delivery projection assertions remain green

**Step 7: Commit**

```bash
git add \
  src/coordinator/prompt-assembler.ts \
  src/coordinator/pipeline.ts \
  src/storage/pg/clawti-engine.ts \
  src/server/engine.ts \
  src/coordinator/__tests__/prompt-block-layering.test.ts \
  src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts \
  src/coordinator/__tests__/explicit-segment-contract.test.ts \
  src/coordinator/prompt-assembler.source.test.ts
git commit -m "feat: add cache-safe prompt block layering"
```

**Acceptance criteria:**
- wrapper-only dynamic context is clearly separated from static prompt content
- existing reply semantics do not regress
- trace/export tests still prove the same decision path visibility

## Task 2: Skills Registry, Workspace-Local Skills, and Wrapper-Only Workbench Memory

**Business outcome:** make skills manageable and auditable, and improve debug/research continuity without changing Alan canonical truth.

**Files:**
- Modify: `skills/README.md`
- Modify: `skills-lock.json`
- Modify: `src/behavior/runtime/workspace-backed-store.ts`
- Modify: `src/testkit/tmp-workspace.ts`
- Create: `src/server/skills/registry.ts`
- Create: `src/server/skills/workspace-scan.ts`
- Create: `src/server/skills/lockfile.ts`
- Create: `src/server/__tests__/skills-registry.test.ts`
- Create: `src/server/__tests__/workspace-skill-discovery.test.ts`
- Create: `src/behavior/runtime/__tests__/workspace-workbench-memory.test.ts`

**Step 1: Write failing registry and discovery tests**

Add tests that prove:
- repo skills can be discovered deterministically
- workspace-local skills can be discovered separately
- lock file metadata records at least `name`, `source`, `hash`, and `owner`
- workbench memory file is optional and does not become a canonical runtime source

**Step 2: Run the new tests to verify they fail**

Run:

```bash
npx vitest run \
  src/server/__tests__/skills-registry.test.ts \
  src/server/__tests__/workspace-skill-discovery.test.ts \
  src/behavior/runtime/__tests__/workspace-workbench-memory.test.ts
```

Expected:
- FAIL because registry/discovery/lock behavior does not exist yet

**Step 3: Implement minimal registry and lockfile support**

Create:
- `src/server/skills/registry.ts`
- `src/server/skills/workspace-scan.ts`
- `src/server/skills/lockfile.ts`

The first cut should:
- read repo-hosted skills deterministically
- scan workspace-local skills from a dedicated support location
- write/read a simple JSON lockfile

Do not wire any of this into planner or delivery behavior.

**Step 4: Add wrapper-only workbench memory behavior**

Update `src/behavior/runtime/workspace-backed-store.ts` and `src/testkit/tmp-workspace.ts` so debug/research/operator flows can materialize a support file such as `WORKBENCH.md` or equivalent, but:
- it must remain optional
- it must not replace PG truth
- it must not become a formal Alan request contract

**Step 5: Update repo skill docs**

Update `skills/README.md` and `skills-lock.json` so the repo explains:
- repo skills are authoritative for repo facts
- workspace-local skills are support-only and owned by the wrapper/product shell

**Step 6: Run focused skills and workspace tests**

Run:

```bash
npx vitest run \
  src/server/__tests__/skills-registry.test.ts \
  src/server/__tests__/workspace-skill-discovery.test.ts \
  src/behavior/runtime/__tests__/workspace-backed-store.test.ts \
  src/behavior/runtime/__tests__/workspace-backed-store-policy.test.ts \
  src/behavior/runtime/__tests__/workspace-workbench-memory.test.ts
```

Expected:
- PASS
- no canonical-state regressions

**Step 7: Commit**

```bash
git add \
  skills/README.md \
  skills-lock.json \
  src/server/skills/registry.ts \
  src/server/skills/workspace-scan.ts \
  src/server/skills/lockfile.ts \
  src/server/__tests__/skills-registry.test.ts \
  src/server/__tests__/workspace-skill-discovery.test.ts \
  src/behavior/runtime/workspace-backed-store.ts \
  src/testkit/tmp-workspace.ts \
  src/behavior/runtime/__tests__/workspace-workbench-memory.test.ts
git commit -m "feat: add wrapper-side skills registry and workbench memory"
```

**Acceptance criteria:**
- skills provenance is inspectable
- workspace-local skills are manageable
- no new wrapper truth source leaks into kernel semantics

## Task 3: Provider Catalog, Runtime Config Consolidation, and Usage Attribution

**Business outcome:** improve model governance, fallback visibility, and cost/accounting clarity.

**Files:**
- Modify: `src/llm/adapter.ts`
- Modify: `src/server/config.ts`
- Modify: `dashboard/src/lib/config-parser.ts`
- Create: `src/llm/provider-catalog.ts`
- Create: `src/llm/runtime-config.ts`
- Create: `src/llm/__tests__/provider-catalog.test.ts`
- Modify: `src/llm/__tests__/adapter.test.ts`
- Modify: `src/server/__tests__/config.test.ts`
- Test: `src/__tests__/conformance/provider-probe.conformance.test.ts`

**Step 1: Write failing catalog/config tests**

Add tests that assert:
- provider metadata can be resolved from one central catalog
- runtime config separates model-selection envs from non-model runtime knobs
- fallback and usage attribution have one normalized shape

**Step 2: Run the tests to verify they fail**

Run:

```bash
npx vitest run \
  src/llm/__tests__/provider-catalog.test.ts \
  src/llm/__tests__/adapter.test.ts \
  src/server/__tests__/config.test.ts
```

Expected:
- FAIL because provider catalog/runtime config modules do not exist yet

**Step 3: Create the provider catalog**

Create `src/llm/provider-catalog.ts` with a first-cut structure for:
- provider id
- api format
- access type
- capability flags
- fallback relationships

Do not move S1/S2 model authority away from envs.

**Step 4: Create runtime config split**

Create `src/llm/runtime-config.ts` and update `src/server/config.ts` so:
- model selection remains env-authoritative
- non-model runtime knobs are centralized
- dashboard config parsing can consume the normalized shape

**Step 5: Normalize usage/fallback attribution in adapter**

Update `src/llm/adapter.ts` so diagnostics and usage metadata are emitted through one normalized shape that downstream tracking can consume.

**Step 6: Run focused provider and conformance tests**

Run:

```bash
npx vitest run \
  src/llm/__tests__/provider-catalog.test.ts \
  src/llm/__tests__/adapter.test.ts \
  src/server/__tests__/config.test.ts \
  src/__tests__/conformance/provider-probe.conformance.test.ts
```

Expected:
- PASS
- adapter behavior remains backward compatible for current tests

**Step 7: Commit**

```bash
git add \
  src/llm/provider-catalog.ts \
  src/llm/runtime-config.ts \
  src/llm/adapter.ts \
  src/server/config.ts \
  dashboard/src/lib/config-parser.ts \
  src/llm/__tests__/provider-catalog.test.ts \
  src/llm/__tests__/adapter.test.ts \
  src/server/__tests__/config.test.ts
git commit -m "feat: add provider catalog and runtime config split"
```

**Acceptance criteria:**
- provider/fallback/accounting logic is easier to inspect
- no regression in current provider probe and adapter tests
- S1/S2 env authority remains intact

## Task 4: Streaming Reliability and Inline Artifact Contract

**Business outcome:** make the dashboard feel more reliable under reconnect/failure and make outputs easier to understand.

**Files:**
- Modify: `dashboard/src/lib/api.ts`
- Modify: `dashboard/src/components/chat/ChatPanel.tsx`
- Modify: `dashboard/src/components/chat/AssetControls.tsx`
- Modify: `dashboard/src/app/api/v1/[...path]/route.ts`
- Create: `dashboard/src/lib/chat-stream-events.ts`
- Create: `dashboard/src/components/chat/ArtifactCard.tsx`
- Create: `dashboard/src/components/chat/__tests__/ChatPanel.test.tsx`
- Create: `dashboard/src/lib/__tests__/chat-stream-events.test.ts`

**Step 1: Write failing stream and artifact tests**

Add tests that prove:
- SSE events are parsed into a stable internal event shape
- reconnect/done/error handling preserves final assistant content
- structured artifact payloads can render without depending on plain-text scraping

**Step 2: Run the tests to verify they fail**

Run:

```bash
npx vitest run \
  dashboard/src/lib/__tests__/chat-stream-events.test.ts \
  dashboard/src/components/chat/__tests__/ChatPanel.test.tsx
```

Expected:
- FAIL because the stable stream event layer and artifact card do not exist yet

**Step 3: Extract stream event parsing**

Create `dashboard/src/lib/chat-stream-events.ts` and move low-level event parsing out of `dashboard/src/lib/api.ts`.

First-cut scope:
- `delta`
- `done`
- `error`
- `segments_complete` passthrough

**Step 4: Update the dashboard stream client**

Update `dashboard/src/lib/api.ts` and `dashboard/src/components/chat/ChatPanel.tsx` so the UI:
- handles stream events through the new parser
- preserves current text streaming behavior
- is ready to render structured artifacts later

**Step 5: Add a small artifact contract**

Create `dashboard/src/components/chat/ArtifactCard.tsx` and wire the simplest possible artifact rendering path for structured payloads that are already available or can be passed through without changing kernel semantics.

Do not redesign the whole dashboard in this task.

**Step 6: Keep the dashboard proxy streaming-safe**

Update `dashboard/src/app/api/v1/[...path]/route.ts` only if needed to preserve headers/body behavior for SSE passthrough.

**Step 7: Run dashboard-focused verification**

Run:

```bash
npx vitest run \
  dashboard/src/lib/__tests__/chat-stream-events.test.ts \
  dashboard/src/components/chat/__tests__/ChatPanel.test.tsx
```

Expected:
- PASS

Then run:

```bash
npx vitest run \
  src/coordinator/__tests__/explicit-segment-contract.test.ts \
  src/server/routes/__tests__/anthropic.test.ts \
  src/__tests__/api-v1-routes.test.ts
```

Expected:
- PASS
- no transport contract regressions

**Step 8: Commit**

```bash
git add \
  dashboard/src/lib/chat-stream-events.ts \
  dashboard/src/lib/api.ts \
  dashboard/src/components/chat/ChatPanel.tsx \
  dashboard/src/components/chat/ArtifactCard.tsx \
  dashboard/src/components/chat/AssetControls.tsx \
  dashboard/src/app/api/v1/[...path]/route.ts \
  dashboard/src/lib/__tests__/chat-stream-events.test.ts \
  dashboard/src/components/chat/__tests__/ChatPanel.test.tsx
git commit -m "feat: improve dashboard streaming reliability and artifact rendering"
```

**Acceptance criteria:**
- dashboard recovers cleanly from common stream issues
- artifact-capable UI exists without changing Alan kernel truth
- explicit segment transport tests remain green

## Task 5: Sidecar Task Registry and Capability-Gated Attachments

**Business outcome:** prepare research/admin/operator sidecars for future growth and reduce invalid attachment/model combinations.

**Files:**
- Modify: `src/server/routes/debug.ts`
- Modify: `src/server/routes/admin.ts`
- Modify: `src/server/routes/shared/pg-chat-routes.ts`
- Modify: `src/server/routes/api-v1.ts`
- Create: `src/server/sidecar/task-registry.ts`
- Create: `src/server/attachments/capability-gate.ts`
- Create: `src/server/__tests__/sidecar-task-registry.test.ts`
- Create: `src/server/__tests__/attachment-capability-gate.test.ts`

**Step 1: Write failing sidecar and capability tests**

Add tests that assert:
- sidecar tasks can be declared in one registry
- registry entries stay out of the main product chat path unless explicitly invoked
- unsupported attachment/model combinations are rejected before execution

**Step 2: Run the tests to verify they fail**

Run:

```bash
npx vitest run \
  src/server/__tests__/sidecar-task-registry.test.ts \
  src/server/__tests__/attachment-capability-gate.test.ts
```

Expected:
- FAIL because the registry and gate do not exist yet

**Step 3: Create the sidecar registry**

Create `src/server/sidecar/task-registry.ts` with the minimum structure needed for:
- task id
- owner/surface
- allowed route family
- required capabilities

Keep it for research/admin/operator style sidecars only.

**Step 4: Add attachment capability gate**

Create `src/server/attachments/capability-gate.ts` and wire it into the wrapper route layer so unsupported attachment/model combinations fail early and clearly.

Do not add broad multimodal behavior in this task. Just add gating.

**Step 5: Run focused route and capability verification**

Run:

```bash
npx vitest run \
  src/server/__tests__/sidecar-task-registry.test.ts \
  src/server/__tests__/attachment-capability-gate.test.ts \
  src/server/routes/__tests__/admin.test.ts \
  src/__tests__/api-v1-routes.test.ts
```

Expected:
- PASS
- sidecar registry does not leak into normal chat routing

**Step 6: Commit**

```bash
git add \
  src/server/sidecar/task-registry.ts \
  src/server/attachments/capability-gate.ts \
  src/server/routes/debug.ts \
  src/server/routes/admin.ts \
  src/server/routes/shared/pg-chat-routes.ts \
  src/server/routes/api-v1.ts \
  src/server/__tests__/sidecar-task-registry.test.ts \
  src/server/__tests__/attachment-capability-gate.test.ts
git commit -m "feat: add sidecar task registry and attachment capability gate"
```

**Acceptance criteria:**
- sidecar extensibility is improved without creating a second main runtime
- invalid attachment/model combinations fail early
- route contract tests remain green

## Final Verification

After all tasks are complete, run:

```bash
npm run typecheck
npm run test:contract
npm run verify:soulvai2:release-gate
```

Expected:
- all commands exit 0

Then run these focused suites if any prompt/transport/runtime tests changed during fixes:

```bash
npx vitest run \
  src/coordinator/__tests__/behavior-runtime-context-prompt.test.ts \
  src/coordinator/__tests__/explicit-segment-contract.test.ts \
  src/server/__tests__/engine-full-path-trace.test.ts \
  src/server/__tests__/engine-behavior-runtime.test.ts \
  src/server/routes/__tests__/soulvai2.test.ts
```

Expected:
- PASS

## Release Readiness Checklist

- Prompt block layering remains wrapper-only and trace-safe
- Skills/workbench additions remain support infrastructure, not canonical truth
- Provider catalog does not replace env-authoritative S1/S2 selection
- Dashboard streaming changes do not regress SSE transport behavior
- Sidecar registry does not become a second main orchestration path

## Recommended Execution Order

1. Task 1
2. Task 3
3. Task 4
4. Task 2
5. Task 5

Rationale:
- Task 1 and Task 3 produce the highest near-term stability and governance gains.
- Task 4 has visible product value but depends on keeping transport stable.
- Task 2 and Task 5 are useful, but should land after core prompt/config/stream changes settle.

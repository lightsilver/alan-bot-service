# Full-Path User Anchor Repair Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Stop production full-path chats from feeling self-directed or "已读不回" by auditing prompt-tail hazards, restoring runtime overlay injection, avoiding false early-contact fallback, and forcing execute-first handling for user turns that ask for direct action instead of clarification.

**Architecture:** This is a two-repo fix. First, repair the `soulvai2` product route so authenticated chat requests reliably send `relationship_context` and `request_behavior_overlay`. Then harden `alan-bot-service` full-path behavior so missing overlay does not collapse to default early-contact and so action-demand user turns are interpreted and rendered as execute-first, question-last turns.

**Tech Stack:** Next.js route handlers in `soulvai2`, TypeScript Node services in `alan-bot-service`, PG-backed production traces, Vitest, `node:test`, full-path prompt assembly, System 1 prompt shaping.

---

## Root Cause To Fix

Production evidence from `soulvai2.alan_traces` on 2026-04-02 shows:

- recent reactive production chat is `full`, not `limited`
- in the last 7 days, `1311/1311` reactive traces were `entry_mode="full"`
- `1284/1311` full traces were missing `event.metadata.relationship_context`
- `1279/1311` full traces were missing `event.metadata.request_behavior_overlay`
- in a recent 200-trace production sample, `0/200` full traces ended `s2_input.messages` with an assistant tail message, so `assistantPrefill` is a real structural risk but not the leading verified production cause for the current bad sample
- checked-in envs set `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true`, but deployment truth must still be verified from traces rather than assumed from repo files

This creates a degraded full-path mode:

1. product route often does not provide runtime overlay
2. full-path prompt contract falls back too aggressively to default `level=1 / effective_level=1 / warmth_boosted=false`
3. early-contact contract allows a light clarifying question
4. S1 can misread "do more / continue / give me action" as preference feedback instead of an execute-now request
5. S2 then asks the user what they meant instead of directly performing a concrete action beat

The production bad sample to lock:

- user: `一般，怎么没有些其他动作`
- bad full-path reply: `你想要安慰，还是解决办法？...`
- bad S1 cognitive projection: "need more data / optimize future engagements"

Important nuance:

- `assistantPrefill` in `prompt-assembler.ts` is a legitimate self-continuation hazard and should be guarded
- but for the verified production sample, the strongest evidence still points to: missing overlay -> false early-contact contract -> S1 clarification drift -> S2 asks instead of acts

---

### Task 0: Audit And Guard Against Assistant Prefill On Reactive Full-Path

**Repo:** `alan-bot-service`

**Files:**
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/__tests__/assembler-quality.test.ts`
- Modify: `src/server/routes/presets.ts`

**Why this task exists**

`assistantPrefill` at `src/coordinator/prompt-assembler.ts:431-434` is structurally dangerous. If a reactive preset ends the prompt with assistant text, the model continues from itself instead of from the user's latest message.

Recent production traces do not show this as the leading live cause for the current bug, but it is important enough to guard early.

**Step 1: Add a regression that reactive prompt assembly keeps the user turn last**

In `src/coordinator/__tests__/assembler-quality.test.ts`, add a case asserting that normal reactive prompt assembly ends with a `user` message, not an `assistant` message.

**Step 2: Add a targeted assistant-prefill hazard test**

Lock one explicit case proving:

- if `assistantPrefill` is present, the assembled prompt ends with `assistant`
- reactive chat should not silently allow this shape

**Step 3: Harden prompt assembly**

In `src/coordinator/prompt-assembler.ts`, change behavior so reactive `user_message` / `direct_message` chat either:

- ignores `assistantPrefill`, or
- allows it only behind an explicit non-reactive/allowlisted path

Do not leave this as a silent valid prompt shape for ordinary chat.

**Step 4: Keep preset visibility for operators**

Use `src/server/routes/presets.ts` to preserve preset metadata visibility so any preset containing `assistant_prefill` stays easy to audit.

**Step 5: Run tests**

Run:

```bash
pnpm exec vitest run src/coordinator/__tests__/assembler-quality.test.ts
```

Expected:

- reactive prompt assembly clearly preserves the latest-user-message anchor

**Step 6: Commit**

```bash
git add src/coordinator/prompt-assembler.ts src/coordinator/__tests__/assembler-quality.test.ts src/server/routes/presets.ts
git commit -m "fix: block assistant prefill on reactive chat prompts"
```

---

### Task 1: Verify Full-Path Behavior Context Gate In Real Deployment

**Repo:** `alan-bot-service`

**Files:**
- Modify: `scripts/audit-full-path-overlay-health.ts`
- Modify: `docs/reports/2026-04-01-full-path-live-verification.md`

**Why this task exists**

If `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=false` in real deployment, upstream overlay fixes are invisible to the prompt. Checked-in envs currently say `true`, but deployment truth should be verified from traces and runtime evidence.

**Step 1: Extend the overlay-health audit to include prompt visibility**

Add counts for:

- `request_behavior_overlay` present
- `relationship_context` present
- `__behavior_runtime_context` / prompt supplement present in traces

**Step 2: Run the audit against recent production traces**

Run:

```bash
node --import tsx scripts/audit-full-path-overlay-health.ts --days=7
```

Expected:

- the report shows whether overlay absence is a transport problem, a gate problem, or both

**Step 3: Record the production truth**

Update `docs/reports/2026-04-01-full-path-live-verification.md` with:

- gate verified on/off state
- trace evidence for prompt supplement presence

**Step 4: Commit**

```bash
git add scripts/audit-full-path-overlay-health.ts docs/reports/2026-04-01-full-path-live-verification.md
git commit -m "chore: verify full-path behavior context gate in production"
```

---

### Task 2: Lock The Production Failure Into Deterministic Regressions

**Repo:** `alan-bot-service`

**Files:**
- Create: `src/coordinator/__tests__/execute-first-intent.test.ts`
- Create: `src/server/__tests__/engine-full-path-user-anchor.test.ts`
- Modify: `src/coordinator/__tests__/assembler-quality.test.ts`
- Modify: `src/coordinator/system1/__tests__/system1.test.ts`

**Step 1: Add a focused execute-first intent test file**

Create `src/coordinator/__tests__/execute-first-intent.test.ts` with cases like:

```ts
it.each([
  '一般，怎么没有些其他动作',
  '来点动作',
  '别问我，直接来',
  '具体一点',
  '继续',
  '你就做',
])('detects execute-first request: %s', (text) => {
  expect(detectExecuteFirstIntent(text)).toBe(true);
});
```

**Step 2: Add a full-path regression that fails if the turn becomes clarification-first**

Create `src/server/__tests__/engine-full-path-user-anchor.test.ts` around the production bad sample.

Lock these expectations:

- full-path remains `entry_mode="full"`
- missing overlay does not force default early-contact behavior when runtime state is available
- prompt/runtime contract includes an execute-first rule
- generated turn budget for the sample does not allow a clarification question by default

**Step 3: Extend prompt assembly tests**

Add assertions in `src/coordinator/__tests__/assembler-quality.test.ts` that execute-first turns include:

- direct answer first
- no clarification-first phrasing
- `max_questions = 0` or equivalent hard rule

**Step 4: Extend System 1 prompt tests**

Add assertions in `src/coordinator/system1/__tests__/system1.test.ts` that the S1 prompt explicitly teaches the model not to turn action-demand user turns into preference-clarification tasks.

**Step 5: Run the failing tests**

Run:

```bash
pnpm exec vitest run src/coordinator/__tests__/execute-first-intent.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/system1/__tests__/system1.test.ts
```

Expected:

- new tests fail because execute-first handling and fallback behavior are not implemented yet

**Step 6: Commit the test scaffold**

```bash
git add src/coordinator/__tests__/execute-first-intent.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/system1/__tests__/system1.test.ts
git commit -m "test: lock full-path user-anchor regressions"
```

---

### Task 3: Repair Product-Side Overlay Injection Reliability

**Repo:** `soulvai2`

**Files:**
- Modify: `/Users/lightsilver/workspace/soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts`
- Modify: `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.ts`
- Modify: `/Users/lightsilver/workspace/soulvai2/src/app/api/vibe/agents/chat-route.source.test.ts`
- Modify: `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.test.ts`

**Step 1: Inspect the authenticated chat route call site**

Confirm the route still constructs metadata via `buildChatRuntimeContextMetadata({...})` and that authenticated branches cannot silently skip the relationship payload when user/session data exists.

**Step 2: Make overlay construction mandatory for authenticated agent chat**

In `/Users/lightsilver/workspace/soulvai2/src/app/api/vibe/agents/[id]/chat/route.ts`, ensure the bot-service request always includes:

- `relationship_context`
- `request_behavior_overlay.relationship`
- `request_behavior_overlay.installed_skills`
- `request_behavior_overlay.active_scenario`
- `request_behavior_overlay.emotion_dials` when available

If some upstream DB reads fail or return nullish values, the route should still send normalized authenticated metadata instead of dropping the whole overlay.

**Step 3: Normalize the helper to never emit partial authenticated emptiness**

In `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.ts`, keep guest behavior unchanged, but make authenticated calls produce a stable overlay shape even when:

- skills are empty
- scenario is null
- emotion dials are absent
- relationship row is partial but caller is authenticated

**Step 4: Add route-level source assertions**

Update `/Users/lightsilver/workspace/soulvai2/src/app/api/vibe/agents/chat-route.source.test.ts` to assert the authenticated route still calls `buildChatRuntimeContextMetadata({...})` with authenticated inputs and forwards the resulting metadata to bot-service.

**Step 5: Add helper-level value tests**

Update `/Users/lightsilver/workspace/soulvai2/src/lib/vibe-chat-runtime-context.test.ts` with cases proving:

- authenticated route with partial relationship still emits overlay
- authenticated route with empty skills/scenario still emits overlay
- guest route still emits no overlay

**Step 6: Run soulvai2 tests**

Run:

```bash
cd /Users/lightsilver/workspace/soulvai2 && pnpm test:node src/lib/vibe-chat-runtime-context.test.ts src/app/api/vibe/agents/chat-route.source.test.ts
```

Expected:

- helper tests pass
- source tests confirm the route still forwards runtime metadata

**Step 7: Commit in soulvai2**

```bash
cd /Users/lightsilver/workspace/soulvai2
git add src/app/api/vibe/agents/[id]/chat/route.ts src/lib/vibe-chat-runtime-context.ts src/app/api/vibe/agents/chat-route.source.test.ts src/lib/vibe-chat-runtime-context.test.ts
git commit -m "fix: always send authenticated chat runtime overlay"
```

---

### Task 4: Stop Missing Overlay From Collapsing Full-Path Into False Early Contact

**Repo:** `alan-bot-service`

**Files:**
- Create: `src/coordinator/runtime-relationship-fallback.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/full-path-context.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/__tests__/engine-full-path-trace.test.ts`
- Modify: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Add a deterministic relationship fallback helper**

Create `src/coordinator/runtime-relationship-fallback.ts` with a function like:

```ts
export function resolveRuntimeRelationshipContext(input: {
  metadataRelationship?: Record<string, unknown> | null;
  requestOverlayRelationship?: Record<string, unknown> | null;
  runtimeState?: RuntimeState | null;
  cardRelationship?: Record<string, unknown> | null;
}): Record<string, unknown> {
  // priority:
  // 1. metadata relationship_context
  // 2. request_behavior_overlay.relationship
  // 3. runtimeState-derived level estimate
  // 4. card relationship_context
  // 5. neutral non-early-contact fallback (level 2, not level 1)
}
```

**Step 2: Derive relationship context from runtime state when metadata is absent**

Use pre-event runtime state already available in:

- `src/server/engine.ts`
- `src/storage/pg/clawti-engine.ts`

If request metadata is missing but runtime state exists, synthesize a relationship object before `Pipeline.run()` so the prompt contract does not default to `level=1`.

If neither metadata nor runtime state can provide a relationship estimate, use a neutral mid-tier fallback rather than false early-contact.

**Step 3: Feed the same fallback into pipeline contract building**

In `src/coordinator/pipeline.ts`, replace the current direct fallback chain:

```ts
metadataRelationship ?? cardRelationship ?? { level: 1, effective_level: 1, warmth_boosted: false }
```

with the shared helper so full-path prompt rules and full-path evidence use the same resolved relationship truth.

**Step 4: Extend trace evidence**

In `src/coordinator/full-path-context.ts` and the engine adapters, preserve both:

- raw request overlay
- resolved relationship fallback source

so future production audits can distinguish "product sent it" from "engine synthesized it."

**Step 5: Add trace and PG adapter tests**

Update:

- `src/server/__tests__/engine-full-path-trace.test.ts`
- `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

Lock these cases:

- metadata present: engine uses metadata
- metadata missing but runtime state present: engine synthesizes relationship context
- no metadata and no runtime state: final fallback is neutral

**Step 6: Run tests**

Run:

```bash
pnpm exec vitest run src/server/__tests__/engine-full-path-trace.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts
```

Expected:

- trace tests prove full-path no longer blindly falls back to level 1 when state exists

**Step 7: Commit**

```bash
git add src/coordinator/runtime-relationship-fallback.ts src/coordinator/pipeline.ts src/coordinator/full-path-context.ts src/server/engine.ts src/storage/pg/clawti-engine.ts src/server/__tests__/engine-full-path-trace.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts
git commit -m "fix: derive full-path relationship context from runtime state"
```

---

### Task 5: Add Execute-First User Intent Instead Of Clarification-First Drift

**Repo:** `alan-bot-service`

**Files:**
- Create: `src/coordinator/execute-first-intent.ts`
- Modify: `src/coordinator/system1/prompt.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/system1/__tests__/system1.test.ts`
- Modify: `src/coordinator/__tests__/execute-first-intent.test.ts`

**Step 1: Add a raw-text execute-first detector**

Create `src/coordinator/execute-first-intent.ts` with explicit cues for:

- `来点动作`
- `别问我`
- `直接来`
- `具体一点`
- `继续`
- `你就做`
- English equivalents like `just do it`, `don't ask`, `be more specific`, `continue`

The first version should be deterministic and conservative.

**Step 2: Teach S1 not to misread execution-demand turns**

In `src/coordinator/system1/prompt.ts`, add a new instruction block like:

```text
If the user is explicitly asking for more concrete action, continuation, or direct execution,
do not reinterpret the turn as a request for preference clarification.
Prefer an execute-first reading over a meta-conversational reading.
```

Make this concrete with phrase-level guidance and examples in the S1 prompt instructions. Do not leave this as a vague semantic preference.

**Step 3: Thread execute-first intent through pipeline prompt shaping**

In `src/coordinator/pipeline.ts`, detect execute-first intent from the raw user message and surface it into:

- prompt-writing directives
- runtime contract shaping for S2
- answer-first guardrails for full-path prompt construction

Do not route this through limited planner logic; the production failure is happening on `full`.

**Step 4: Expand tests**

Update:

- `src/coordinator/system1/__tests__/system1.test.ts`
- `src/coordinator/__tests__/execute-first-intent.test.ts`

Lock:

- direct execution-demand phrases are detected
- S1 prompt contains explicit anti-clarification guidance for execute-first turns

**Step 5: Run tests**

Run:

```bash
pnpm exec vitest run src/coordinator/__tests__/execute-first-intent.test.ts src/coordinator/system1/__tests__/system1.test.ts
```

Expected:

- execute-first detection and S1 prompt guidance pass

**Step 6: Commit**

```bash
git add src/coordinator/execute-first-intent.ts src/coordinator/system1/prompt.ts src/coordinator/pipeline.ts src/coordinator/system1/__tests__/system1.test.ts src/coordinator/__tests__/execute-first-intent.test.ts
git commit -m "feat: add execute-first intent for action-demand user turns"
```

---

### Task 6: Hard-Gate Full-Path Questions For Execute-First Turns

**Repo:** `alan-bot-service`

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/__tests__/assembler-quality.test.ts`
- Modify: `src/coordinator/pipeline-runtime-contract.source.test.ts`

**Step 1: Add an execute-first branch to the runtime contract**

In `src/coordinator/pipeline.ts`, when execute-first intent is active:

- set the effective turn contract to `max_questions = 0`
- require one concrete action or direct answer beat first
- disallow clarification-first branching such as "你想要安慰还是解决办法？"

**Step 2: Add a prompt-level hard rule**

In `src/coordinator/prompt-assembler.ts`, inject a compact high-priority directive for execute-first turns, for example:

```text
This turn is execute-first.
Do not ask the user to clarify what kind of response they want.
Answer with one concrete action / concrete answer beat first.
```

**Step 3: Extend contract and assembler tests**

Update:

- `src/coordinator/__tests__/assembler-quality.test.ts`
- `src/coordinator/pipeline-runtime-contract.source.test.ts`

Lock:

- execute-first turns force question budget to zero
- execute-first directive appears ahead of lower-priority card warmth/progression instructions

**Step 4: Run tests**

Run:

```bash
pnpm exec vitest run src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/pipeline-runtime-contract.source.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts
```

Expected:

- the production bad sample no longer permits clarification-first output

Do **not** globally floor all turns to `max_questions = 1`.
For this bug, the safer rule is targeted:

- execute-first turns: `max_questions = 0`
- ordinary turns: keep existing question-budget logic unless production evidence says otherwise

**Step 5: Commit**

```bash
git add src/coordinator/pipeline.ts src/coordinator/prompt-assembler.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/pipeline-runtime-contract.source.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts
git commit -m "fix: force execute-first turns to answer before asking"
```

---

### Task 7: Add Production Verification And Overlay Health Audit

**Repo:** `alan-bot-service`

**Files:**
- Create: `scripts/audit-full-path-overlay-health.ts`
- Modify: `docs/reports/2026-04-01-full-path-live-verification.md`

**Step 1: Add a small overlay-health audit script**

Create `scripts/audit-full-path-overlay-health.ts` that reports:

- recent reactive trace count
- full-path count
- missing `relationship_context`
- missing `request_behavior_overlay`
- top workspaces affected

**Step 2: Verify post-fix production behavior**

Run:

```bash
node --import tsx scripts/audit-full-path-overlay-health.ts --days=7
```

Expected after fix:

- missing overlay counts drop materially for authenticated product chat

**Step 3: Re-run the live field audit**

Run:

```bash
npm run verify:soulvai2:field-audit -- --workspace-key 9cc7a54a-64d8-4d2b-b496-445ec8b278c3
```

Expected:

- trace shows full-path context populated
- request/runtime fields are no longer mostly absent for authenticated chat

**Step 4: Commit**

```bash
git add scripts/audit-full-path-overlay-health.ts docs/reports/2026-04-01-full-path-live-verification.md
git commit -m "chore: add full-path overlay health audit"
```

---

## Implementation Status (updated 2026-04-02 22:15)

### Commits landed on main

1. `1e5d599` — first pass: assistantPrefill guard, config flip, early-contact fallback, execute-first regex, overlay audit log, 4 regression tests
2. `02d9324` — Codex P1/P2 fix: skip card defaults for authenticated upstream, feed relationship+execute-first into S1 prompt, revert config default

### Codex Review Findings (addressed in commit 02d9324)

| ID | Finding | Status |
|----|---------|--------|
| P1-A | `resolveRelationship()` still collapses to card `level=1` because card defaults fire before neutral fallback | **Fixed** — authenticated upstream (has `user_name`) now skips card defaults |
| P1-B | Execute-first computed post-S1, so S1 misreads action requests | **Fixed** — relationship context + execute-first now pre-computed and passed into S1 prompt |
| P2 | Flipping `full_path_behavior_context_view` default is a global side-effect | **Fixed** — reverted to `false`; must be pinned in prod `.env.server` |

### Remaining work per original plan

| Task | Status | Notes |
|------|--------|-------|
| Task 0 | **Partial** | assistantPrefill guarded with user-anchor injection; original plan wanted reactive chat to *ignore* prefill entirely — current approach is a compromise |
| Task 1 | **Pending** | Need to run the audit script against prod traces to verify gate state |
| Task 2 | **Partial** | 4 assembler regression tests landed; still need `execute-first-intent.test.ts` and `engine-full-path-user-anchor.test.ts` |
| Task 3 | **Verified OK** | soulvai2 injection is correct; the gap was config/fallback side |
| Task 4 | **Done** | Cascading fallback with authenticated-upstream detection |
| Task 5 | **Partial** | Regex detector + S2 contract done + S1 prompt feeding done; still need S1 prompt instruction block for anti-clarification guidance |
| Task 6 | **Done** | execute-first turns get `maxQuestions=0` |
| Task 7 | **Partial** | Audit log added to pipeline; audit script not yet created |

## Delivery Order

Implement in this order:

1. Task 0
2. Task 1
3. Task 2
4. Task 4
5. Task 3
6. Task 5
7. Task 6
8. Task 7

Execution notes:

- Task 0 is a prompt-tail hazard guard and should land early.
- Task 1 verifies the prompt-supplement gate before deeper transport work.
- Task 2 locks the production failure before behavior changes.
- Task 4 should begin before Task 3 is considered complete, because the verified production bad sample is a full-path interpretation failure, not only a transport failure.
- Task 3 remains necessary because transport gaps are widespread and make full-path degrade into false early-contact.

## Final Verification

In `alan-bot-service`:

```bash
pnpm exec vitest run src/coordinator/__tests__/execute-first-intent.test.ts src/server/__tests__/engine-full-path-user-anchor.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/system1/__tests__/system1.test.ts src/server/__tests__/engine-full-path-trace.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts
pnpm exec tsc --noEmit
node --import tsx scripts/audit-full-path-overlay-health.ts --days=7
```

In `soulvai2`:

```bash
cd /Users/lightsilver/workspace/soulvai2
pnpm test:node src/lib/vibe-chat-runtime-context.test.ts src/app/api/vibe/agents/chat-route.source.test.ts
pnpm build
```

Production verification:

1. Send an authenticated chat turn that previously triggered clarification-first drift, such as `一般，怎么没有些其他动作`.
2. Confirm the resulting trace remains `entry_mode="full"`.
3. Confirm trace metadata includes `relationship_context` and `request_behavior_overlay`.
4. Confirm the reply gives a concrete action / concrete answer beat before any question.
5. Confirm the reply no longer opens with preference clarification like `你想要安慰，还是解决办法？`.

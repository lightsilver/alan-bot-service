# Full-Path User Anchor Repair — Implementation Plan

**Goal:** Stop production full-path chats from self-talking / asking clarification instead of responding to the user.

**Production bad sample:**
- User: `一般，怎么没有些其他动作`
- Bad reply: `你想要安慰，还是解决办法？...`
- Bad S1 projection: "need more data / optimize future engagements"

---

## Root Cause Chain (verified from production traces 2026-04-02)

```
1. soulvai2 sends metadata but overlay often missing
   ↓ 1284/1311 traces missing relationship_context
2. alan-bot-service falls back to card defaults (level=1)
   ↓ false early-contact → restrictive contract
3. S1 misreads action-demand as clarification need
   ↓ cognitive_projection: "need more data"
4. S2 asks "你想要安慰还是解决办法？" instead of acting
```

Additional structural risk: `assistantPrefill` can make LLM continue from itself (0/200 traces in prod, but hazardous).

---

## Completed Work (3 commits on main)

### Commit 1: `1e5d599` — First pass
- [x] Added user-anchor reminder after assistantPrefill (later superseded)
- [x] Changed early-contact fallback to neutral mid-tier level 3
- [x] Added execute-first regex detector (zh/en/ja)
- [x] Added overlay-health audit log in pipeline
- [x] Added 4 assembler regression tests
- [x] Flipped `full_path_behavior_context_view` default to true (later reverted)

### Commit 2: `02d9324` — Codex P1/P2 fix
- [x] **P1-A:** `resolveRelationship()` now skips card defaults when authenticated upstream detected (has `user_name`) — prevents false early-contact
- [x] **P1-B:** Relationship context + execute-first computed pre-S1 and passed into S1 prompt
- [x] **P2:** Reverted `full_path_behavior_context_view` default back to `false` — must pin in prod `.env.server`

### Commit 3: `b882fe4` — Complete mechanism fixes
- [x] Blocked `assistantPrefill` on reactive triggers entirely (not just anchor)
- [x] Added S1 anti-clarification instruction block with concrete examples
- [x] Exported `isExecuteFirstIntent()` with 48-case test suite
- [x] Fixed ZH regex to match "别再问了"

---

## Remaining Work

### R1: Full-path prompt-shape regression for production bad sample

**Why:** The bad sample `一般，怎么没有些其他动作` does NOT hit the execute-first regex. The only defense is the S1 anti-clarification prompt. We need a test that proves the assembled prompt for this exact input contains the right constraints.

**Files:**
- Create: `src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`

**Test cases:**
1. Given authenticated metadata with missing overlay + user message `一般，怎么没有些其他动作`:
   - S1 prompt system text contains "Execute-First Intent Recognition"
   - S1 prompt system text contains the anti-clarification examples
   - Relationship context uses neutral fallback (level 3), NOT early-contact (level 1)
   - Assembled S2 prompt does NOT end with an assistant message
   - Engagement reminder is present in the final user message
2. Given the same input with explicit overlay (level 5, bonded):
   - Relationship context reflects the overlay, not defaults
   - `max_questions` is ≤ 3 (bonded tier), not 0/1 (early-contact)

### R2: S1 prompt content assertion

**Why:** The S1 anti-clarification block is critical soft defense. We need a test that breaks if someone removes it.

**Files:**
- Modify: `src/coordinator/system1/__tests__/system1.test.ts`

**Test cases:**
1. `buildSystem1Prompt()` output system string contains "Execute-First Intent Recognition"
2. System string contains the concrete wrong/correct cognitive_projection examples
3. When `relationshipContext` is provided, it appears in the user message

### R3: Clean up scope creep

**Why:** Codex flagged that commit 1 touched files unrelated to this bug.

**Action:** Verify `behavior-contract.ts` change is inert (already confirmed — it was in the merge branch, not in the 3 fix commits). No revert needed.

### R4: Prod env verification checklist (manual, post-deploy)

After deploy, verify via production traces:

- [ ] `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true` is set in prod `.env.server`
- [ ] `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=primary` is set (for full kernel path)
- [ ] Send `一般，怎么没有些其他动作` via authenticated chat
- [ ] Check trace: `entry_mode="full"`
- [ ] Check trace: `relationship_context` present OR auth-aware fallback logged
- [ ] Check reply: opens with action/response, NOT clarification question
- [ ] Check `[pipeline] overlay-health` log line for correct flags

---

## Execution Order

1. **R1** — full-path prompt-shape regression (can do now, no deploy needed)
2. **R2** — S1 prompt content assertion (can do now)
3. **R3** — verify scope is clean (already confirmed)
4. **R4** — production verification (requires deploy)

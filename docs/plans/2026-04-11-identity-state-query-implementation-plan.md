# Identity State Query Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Stop name/call-me/remember-who-I-am turns from drifting into roleplay or follow-up questions when the answer should come from known state.

**Architecture:** Add one tiny classifier for identity-state queries, resolve a single effective user name from memory first and `metadata.user_name` second, and inject a short high-priority runtime contract for these turns. Keep the normal pipeline and transport unchanged.

**Tech Stack:** TypeScript, Vitest, existing alan-bot-service coordinator pipeline

---

### Task 1: Add failing identity-query tests

**Files:**
- Create: `src/coordinator/__tests__/identity-state-query.test.ts`
- Test: `src/coordinator/__tests__/identity-state-query.test.ts`

**Step 1: Write the failing test**

Add tests for:
- `isIdentityStateQuery()` returns `true` for `你知道我叫什么吗`
- `isIdentityStateQuery()` returns `true` for `谁是 illy`
- `resolveEffectiveUserName()` prefers memory `user.name` over `metadata.user_name`
- `buildIdentityStateQueryContract()` produces a no-follow-up contract

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/coordinator/__tests__/identity-state-query.test.ts`
Expected: FAIL because helper exports do not exist yet

### Task 2: Implement the minimal identity-state-query helpers

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Test: `src/coordinator/__tests__/identity-state-query.test.ts`

**Step 1: Write minimal implementation**

Add:
- `isIdentityStateQuery(userMessage, language)`
- `resolveEffectiveUserName(memoryContext, metadata)`
- `buildIdentityStateQueryContract(...)`

Rules:
- detect only name/call-me/remember-my-name style turns
- prefer memory fact `user.name`
- fallback to trimmed `metadata.user_name`
- contract must say: answer directly, no follow-up, no relationship push, 1-2 short sentences

**Step 2: Run test to verify it passes**

Run: `pnpm vitest run src/coordinator/__tests__/identity-state-query.test.ts`
Expected: PASS

### Task 3: Wire the contract into prompt assembly

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Test: `src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`

**Step 1: Write the failing test**

Add/extend a regression proving that for `你知道我叫什么吗`:
- the assembled user-side prompt contains the identity-state-query contract
- the contract contains direct-answer / no-follow-up language
- the effective name comes from memory when available

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`
Expected: FAIL because the contract is not injected yet

**Step 3: Write minimal implementation**

In `pipeline.ts`:
- build `memoryContext` before prompt assembly
- detect identity-state query from the current user message
- append the identity-state-query contract into `writingDirective` or runtime guidance when detected

Do not add a new route, state machine, or database field.

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`
Expected: PASS

### Task 4: Run focused verification

**Files:**
- Test: `src/coordinator/__tests__/identity-state-query.test.ts`
- Test: `src/coordinator/__tests__/execute-first-intent.test.ts`
- Test: `src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`

**Step 1: Run focused suite**

Run: `pnpm vitest run src/coordinator/__tests__/identity-state-query.test.ts src/coordinator/__tests__/execute-first-intent.test.ts src/coordinator/__tests__/full-path-user-anchor-regression.test.ts`

Expected:
- all tests pass
- no execute-first regressions
- identity-state-query contract is present only for the targeted turn type

**Step 2: Stop**

Do not expand beyond name/call-me/remember-my-name turns in this change.

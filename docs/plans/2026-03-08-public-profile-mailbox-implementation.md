# Public Profile Mailbox Exposure Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Expose `mailbox_address` in the public profile projection and read API when a creator-twin package includes external identity.

**Architecture:** Keep the existing projection/store/engine/api chain. Only extend the projection contract and tests; do not add new identity semantics.

**Tech Stack:** TypeScript, Vitest, existing api-v1 Hono routes.

---

### Task 1: Add failing tests for mailbox exposure

**Files:**
- Modify: `src/public-profile/__tests__/generator.test.ts`
- Modify: `src/public-profile/__tests__/store.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

### Task 2: Extend projection contract

**Files:**
- Modify: `src/public-profile/types.ts`
- Modify: `src/public-profile/generator.ts`

### Task 3: Verify tests and typecheck

**Files:**
- No code changes expected

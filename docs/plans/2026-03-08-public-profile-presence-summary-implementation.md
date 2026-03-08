# Public Profile Presence Summary Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a minimal `public_presence_summary` to the public-profile read surface using existing public-life store data.

**Architecture:** Keep public profile as a lightweight read-side projection. Derive a tiny presence summary from `PublicLifeStore` and attach it in `AlanEngine.getPublicProfile({ user_id })`; do not embed full placements/outcomes or create a new write path.

**Tech Stack:** TypeScript, Vitest, existing api-v1 Hono routes, existing public-life in-memory store.

---

### Task 1: Add failing tests for presence summary

**Files:**
- Create: `src/public-profile/__tests__/presence-summary.test.ts`
- Modify: `src/__tests__/api-v1-routes.test.ts`

### Task 2: Implement summary projection and API hook-up

**Files:**
- Create: `src/public-profile/presence-summary.ts`
- Modify: `src/public-profile/types.ts`
- Modify: `src/server/engine.ts`
- Modify: `src/server/routes/api-v1.ts`

### Task 3: Verify tests and typecheck

**Files:**
- No code changes expected

# Protest Bid Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement `protest_bid` for the limited `user_message` path with a restrained, non-escalatory first cut and focused regression coverage.

**Architecture:** Reuse the same narrow limited-path pattern as `task_confirmation` and `repair_bid`: add one minimal interpretation signal, insert a planner rule and plan builder at the approved priority point, add a bounded fallback template, and surface explainability through the existing decision-basis/projector path. Keep await non-pressuring and avoid any new protest loop mechanics.

**Tech Stack:** TypeScript, Vitest, Alan behavior planner/limited-entry/runtime modules

---

### Task 1: Add failing protest_bid tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts`
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Add tests for:
- `protest_bid_intent` mapping in the limited S1 adapter
- planner resolving `protest_bid`
- planner not stealing `repair_bid`, `repair_acknowledgement`, or `withdrawal_marker`
- plan and await contract
- limited fallback safety
- runtime audit surfacing

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because `protest_bid` signal/rule/builder/fallback do not exist yet.

### Task 2: Implement minimal protest_bid support

**Files:**
- Modify: `src/behavior/event-processor/index.ts`
- Modify: `src/server/behavior-kernel-limited-s1-adapter.ts`
- Modify: `src/behavior/planner/index.ts`
- Modify: `src/behavior/entry-guard.ts`
- Modify: `src/server/behavior-kernel-limited-decision-basis.ts`
- Modify: `src/behavior/entry-guard-projectors.ts`
- Modify: `src/server/behavior-kernel-limited-reply.ts`
- Modify: `src/server/behavior-kernel-limited-entry.ts`

**Step 1: Write minimal implementation**

Implement:
- `protest_bid_intent?: boolean`
- narrow limited S1 adapter heuristic
- planner rule + builder + act type + non-pressuring await contract
- fallback templates
- explainability fields and decision summary
- decision-basis flag

**Step 2: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 3: Focused regression verification and status update

**Files:**
- Modify: `docs/engine/alan-engine-capability-status.md`

**Step 1: Run adjacent focused regressions**

Run: `npm test -- src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`
Expected: PASS

**Step 2: Update capability status**

Mark:
- `protest_bid` as implemented on the limited path
- all V1 spec-listed acts are now covered

**Step 3: Run final verification**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`
Expected: PASS

**Step 4: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

# Repair Bid Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement `repair_bid` for the limited `user_message` path with test-first coverage and minimal behavioral surface area.

**Architecture:** Reuse the existing limited-path pattern established by `task_confirmation`: add one narrow interpretation signal, insert a planner rule and plan builder at the approved priority point, add a bounded fallback template, and surface explainability through the existing limited decision-basis and projector path. Keep runtime wiring unchanged except for the new act flowing through existing contracts.

**Tech Stack:** TypeScript, Vitest, Alan behavior planner/limited-entry/runtime modules

---

### Task 1: Add failing repair_bid tests

**Files:**
- Modify: `src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts`
- Modify: `src/behavior/planner/__tests__/planner.test.ts`
- Modify: `src/server/__tests__/behavior-kernel-limited-reply.test.ts`
- Modify: `src/server/__tests__/engine-behavior-runtime.test.ts`

**Step 1: Write the failing test**

Add tests for:
- `repair_bid_intent` mapping in the limited S1 adapter
- planner resolving `repair_bid` and not stealing `repair_acknowledgement`
- plan contract and await contract
- limited fallback safety
- runtime audit surfacing

**Step 2: Run test to verify it fails**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: FAIL because `repair_bid` signal/rule/builder/fallback do not exist yet.

### Task 2: Implement minimal repair_bid support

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
- `repair_bid_intent?: boolean`
- narrow limited S1 adapter heuristic
- planner rule + builder + act type + contract
- await blueprint for `repair_bid`
- fallback templates
- explainability fields and decision summary
- decision-basis flag

**Step 2: Run test to verify it passes**

Run: `npm test -- src/server/__tests__/behavior-kernel-limited-s1-adapter.test.ts src/behavior/planner/__tests__/planner.test.ts src/server/__tests__/behavior-kernel-limited-reply.test.ts src/server/__tests__/engine-behavior-runtime.test.ts`
Expected: PASS

### Task 3: Focused regression verification

**Files:**
- Modify only if verification exposes a real gap

**Step 1: Run adjacent focused regressions**

Run: `npm test -- src/behavior/__tests__/entry-guard-projectors.test.ts src/server/__tests__/behavior-kernel-limited-entry.test.ts src/server/__tests__/behavior-kernel-limited-decision-basis.test.ts`
Expected: PASS

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

Commit only after all above are green.

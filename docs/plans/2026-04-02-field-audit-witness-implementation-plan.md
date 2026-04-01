# Field Audit Witness Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add env-gated, witness-grade per-field audit instrumentation so each runtime field can be verified with explicit read/compute/write evidence in logs and persisted trace evidence.

**Architecture:** Introduce a shared field-audit module that builds structured witness records from runtime snapshots, module-level audit hooks, and final trace evidence. Gate the heavy instrumentation behind config/env flags so production can run quietly by default, while strict verification mode emits both verbose logs and persisted structured audit payloads.

**Tech Stack:** TypeScript, Vitest, PG-backed trace persistence, Alan debug/trace envelope, env-gated runtime config

---

### Task 1: Add config and trace types for field-audit mode

**Files:**
- Modify: `src/server/config.ts`
- Modify: `src/types/debug.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write failing test**

Assert that trace/full-path evidence can carry structured field-audit payloads when strict audit mode is enabled.

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 3: Write minimal implementation**

Add env-backed config and debug types for:
- audit mode
- verbose log mode
- structured per-field witness payloads

**Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

### Task 2: Build shared per-field witness helpers

**Files:**
- Create: `src/server/field-audit.ts`
- Test: `src/server/__tests__/field-audit.test.ts`

**Step 1: Write failing tests**

Cover:
- witness normalization for scalar / object / empty values
- verdicts for active, inactive-but-expected, and missing evidence
- summary counts for read / compute / write coverage

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/server/__tests__/field-audit.test.ts`

**Step 3: Write minimal implementation**

Implement shared helpers to:
- register field witnesses
- merge evidence from multiple modules
- produce verbose log lines
- produce trace-safe structured snapshots

**Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/server/__tests__/field-audit.test.ts`

### Task 3: Wire audit hooks into PG runtime path

**Files:**
- Modify: `src/storage/pg/clawti-engine.ts`
- Modify: `src/server/behavior-trace-stage-envelope.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/behavior/time-sync/index.ts`
- Modify: `src/behavior/state/threshold-overrides.ts`
- Modify: `src/behavior/planner/index.ts`
- Modify: `src/behavior/delivery/commit.ts`
- Test: `src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 1: Write failing tests**

Assert that strict audit mode:
- persists per-field witness evidence into `full_path_evidence`
- records module-level read/compute/write details
- emits deterministic verbose logs for key fields

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 3: Write minimal implementation**

Instrument the PG path to capture:
- request-overlay/runtime-state inputs
- time-sync / threshold / planner / delivery writes
- prompt/runtime context consumption
- final pre/post state deltas

**Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

### Task 4: Add controlled verification/report tooling

**Files:**
- Create: `scripts/verify-full-path-field-audit.ts`
- Modify: `package.json`
- Test: `src/server/__tests__/field-audit.test.ts`

**Step 1: Write failing tests**

Assert that the report generator can classify:
- verified active fields
- expected-empty fields
- missing evidence fields

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run src/server/__tests__/field-audit.test.ts`

**Step 3: Write minimal implementation**

Add a verification/report command that reads strict-audit traces and emits:
- per-field witness table
- coverage summary
- unresolved gaps

**Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run src/server/__tests__/field-audit.test.ts`

### Task 5: Run verification

**Files:**
- No code changes required

**Step 1: Run targeted tests**

Run:
- `pnpm exec vitest run src/server/__tests__/field-audit.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 2: Run broader safety checks**

Run:
- `pnpm exec tsc --noEmit`
- `pnpm exec vitest run src/coordinator/__tests__/full-path-context.test.ts src/coordinator/__tests__/assembler-quality.test.ts src/server/__tests__/behavior-kernel-limited-s2-execution.test.ts src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts`

**Step 3: Run strict field-audit verification**

Run:
- `pnpm exec tsx scripts/verify-full-path-field-audit.ts`

**Step 4: Summarize evidence**

Report:
- which fields have read / compute / write evidence
- which fields are expected-empty under current trigger conditions
- which fields still need dedicated trigger-case runs

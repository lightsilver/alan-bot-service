# Alan Engine Capability Status Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Publish a checkpoint-updated capability and coordination document for the Alan engine mainline.

**Architecture:** Create one canonical markdown document under `docs/engine/` that combines PRD-aligned capability status, explicit TODO ownership, integration guidance, and collaboration rules.

**Tech Stack:** Markdown docs only

---

### Task 1: Create the capability status document shell

**Files:**
- Create: `docs/engine/alan-engine-capability-status.md`

**Step 1: Write the initial sections**
- Purpose
- Source of truth
- Update policy

**Step 2: Save the file and review structure**
- Ensure the audience and document purpose are obvious from the first screen.

### Task 2: Add capability status by subsystem

**Files:**
- Modify: `docs/engine/alan-engine-capability-status.md`

**Step 1: Add status categories**
- Stable
- In Progress
- Planned
- Deferred

**Step 2: Fill current engine subsystems**
- Behavior Kernel Foundations
- Limited Private-Chat Path
- Planner Decision Layer
- Control Plane / Bootstrap
- Public Life / Public Profile
- Debug / Observability

### Task 3: Add implemented / in-progress / planned sections

**Files:**
- Modify: `docs/engine/alan-engine-capability-status.md`

**Step 1: Write implemented-now section**
- List what already exists and should not be rebuilt elsewhere.

**Step 2: Write in-progress section**
- Explain the current mainline work and current stage.

**Step 3: Write planned/TODO section**
- Explicitly list future owned work.

### Task 4: Add integration guidance and collaboration rules

**Files:**
- Modify: `docs/engine/alan-engine-capability-status.md`

**Step 1: Add integration guidance**
- Safe dependencies
- Internal/debug-only surfaces
- Experimental surfaces

**Step 2: Add collaboration rules**
- Prevent duplicate work on side branches.

### Task 5: Verify document quality

**Files:**
- Verify only

**Step 1: Review for clarity and brevity**
- Ensure the document is readable by integrators, not just engine maintainers.

**Step 2: Confirm PRD alignment**
- Ensure the status claims reflect the current engine mainline and the behavior-engine spec.

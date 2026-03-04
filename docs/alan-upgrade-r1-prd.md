# Alan Upgrade PRD (R1)

Version: R1.0  
Date: 2026-03-03  
Status: In implementation

## 1. Background

Current branch already delivered:

- preset cache hot-reload fix
- memory pools in impulse
- minimal custom emotions pipeline
- quick eval endpoint

Remaining gap is productization and operability:

1. custom emotion system lacks per-user adaptive learning
2. evaluation is still ad-hoc, no batch report pipeline
3. dashboard does not provide configuration UX for custom emotions
4. deployment lacks executable scripts/runbook for embedding proxy + social event bus

This PRD closes those gaps in one iteration.

## 2. Goals

### Goal A: Adaptive Custom Emotion Personalization

Deliver an online, lightweight personalization layer:

- keep deterministic base model
- add per-workspace profile that adapts custom emotion impact
- no external ML service required

### Goal B: Batch A/B Evaluation Pipeline

Provide an internal API to:

- run multiple prompt cases in one request
- compare Alan vs ST (optional)
- score with Judge (optional)
- persist report JSON and list/query reports

### Goal C: Dashboard Configuration UI

Provide UI for:

- viewing current custom emotion definitions and state
- editing custom emotion config (baseline/range/projection)
- applying changes without restart

### Goal D: Deployment Delivery Pack

Provide scripts/docs to deploy:

- embedding proxy
- social event bus server
- health checks and quick smoke commands

## 3. Scope

### In Scope

- backend adaptive profile store and update logic
- admin APIs for batch eval and custom emotion config
- dashboard page + sidebar entry for custom emotion config
- deploy scripts and runbook markdown

### Out of Scope

- heavyweight model training pipeline
- fully automated cloud deployment (Terraform/K8s)
- redesigning core 6D base emotion model

## 4. Functional Requirements

### FR-1 Adaptive Profile

1. Add profile file at `internal/custom-emotion-profile.json`
2. Profile supports:
   - per-emotion `delta_gain`
   - optional projection adjustment overrides
   - update metadata (`updated_at`, `version`)
3. Pipeline applies profile during custom delta update/project
4. Pipeline updates profile each turn with bounded heuristics based on:
   - decision outcome (`reply/hesitate/suppress`)
   - trigger type
   - custom delta magnitude

### FR-2 Batch Evaluation

1. New endpoint: `POST /admin/eval/batch`
2. Input:
   - cases: `{ id, prompts[] }[]`
   - optional ST config
   - optional judge config
3. Output:
   - per-case replies and metrics
   - aggregate latency and score summaries
   - persisted `report_id`
4. New endpoints:
   - `GET /admin/eval/reports`
   - `GET /admin/eval/reports/:id`

### FR-3 Custom Emotion Config API

1. New endpoints:
   - `GET /admin/custom-emotions`
   - `POST /admin/custom-emotions`
2. POST updates `internal/card-data.json` custom emotion block
3. Pipeline card cache invalidated after update (effective next request)

### FR-4 Dashboard UX

1. New page: `/custom`
2. Show:
   - custom emotions from backend
   - current `custom_state`
   - profile gains
3. Edit and save:
   - baseline
   - range
   - projection weights
   - delta gain

### FR-5 Deployment Pack

1. Add deploy scripts under `deploy/`:
   - `deploy-embedding-proxy.sh`
   - `deploy-social-server.sh`
   - `healthcheck.sh`
2. Add runbook doc with env vars, start commands, smoke tests

## 5. Non-Functional Requirements

- Backward compatible with legacy `emotion_state.md`
- Fail-safe: profile/config parse errors fall back to defaults
- Bounded updates: no unbounded gain growth
- Test coverage for new routes and core adaptive logic

## 6. Acceptance Criteria

1. Adaptive profile file is created and updated after runtime interactions
2. `admin/eval/batch` can produce and persist report JSON
3. Dashboard `/custom` can load + save config successfully
4. Updating config takes effect next turn without restart
5. Deployment scripts exist and are executable
6. `npm run typecheck` passes
7. New targeted tests pass

## 7. Implementation Plan

Phase 1:

- adaptive profile store + pipeline integration
- custom emotion config API

Phase 2:

- batch eval APIs + report persistence
- tests for APIs

Phase 3:

- dashboard custom page + api client/types

Phase 4:

- deployment scripts + runbook
- final verification and release notes

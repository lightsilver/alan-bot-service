# Memory Core PRD3 Handoff (Draft)

Updated: 2026-03-04  
Branch: `feat/memory-core`  
Scope: PRD3 §6 P2.1 Structured memory depth + PG dual-path parity hardening

## 1. Summary

This branch delivers structured companion memory across four layers:

1. facts
2. episodes
3. affective traces
4. commitments

It also hardens PG-backed persistence parity for Soulvai mode, including:

1. incremental structured sync (upsert/delete)
2. stale-write guards (`row_updated_at`)
3. coalesced flush loop
4. no-op snapshot skip
5. recall-trace persistence
6. persist stats observability + reset endpoints

## 2. PRD Alignment

Relevant PRD3 sections:

1. §6 P2.1 Structured memory depth (facts/episodes/affect/commitments)
2. §7.2 Engineering acceptance gates (contract stability + tests)
3. §10.4 Runtime path fragmentation risk mitigation (default vs PG mode)

Status:

1. implemented: structured memory four-layer extraction/read chain
2. implemented: PG runtime parity and persistence hardening
3. implemented: additive observability endpoints for memory persistence

## 3. API Contract Impact (Additive)

### 3.1 Endpoints Added

Admin:

1. `GET /admin/memory/persist-stats`
2. `POST /admin/memory/persist-stats/reset`

API v1:

1. `GET /api/v1/memory/persist-stats`
2. `POST /api/v1/memory/persist-stats/reset`

### 3.2 Endpoint Changed (Backward Compatible)

1. `GET /admin/memory/snapshot`
   - Adds optional query param: `include_persist_stats`
   - When enabled: adds `persist_stats` in response
2. `GET /api/v1/memory/snapshot`
   - Transparently forwards query + payload from admin route

### 3.3 Persist Stats Fields

Typical `persist_stats` shape:

1. `flushAttempts`
2. `flushSuccesses`
3. `flushRuns` (compat alias of `flushSuccesses`)
4. `noOpSkips`
5. `flushErrors`
6. `lastErrorAt`
7. `lastErrorMessage` (sanitized + truncated)
8. per-layer upsert/delete counters

Compatibility:

1. For unsupported stores (e.g. SQLite), routes return `persist_stats: null`
2. No existing field removals or semantic repurpose

## 4. Data/Storage Impact

Touched storage:

1. sqlite (in-memory reconstruction state for PG adapter)
2. pg (structured mirror tables)

Migration:

1. no explicit one-shot migration script required
2. adapter self-heals schema using `CREATE TABLE IF NOT EXISTS` + `ADD COLUMN IF NOT EXISTS`

## 5. Verification Evidence

Primary branch-scope test command:

```bash
npm test -- src/storage/pg/__tests__/memory-pg.test.ts \
          src/storage/pg/__tests__/soulvai-engine-memory.test.ts \
          src/memory/__tests__/store.test.ts \
          src/action/__tests__/memory.test.ts \
          src/server/routes/__tests__/admin.test.ts \
          src/__tests__/api-v1-routes.test.ts
```

Recent result: all listed suites passed.

## 6. Risks

1. `persist_stats` is process-memory scoped and resets on service restart.
2. Reset endpoint is not an atomic transactional snapshot boundary if flush is concurrent.
3. Global repo `typecheck` still has cross-domain historical failures outside memory-core ownership.

## 7. Rollback Plan

1. Revert feature commits on `feat/memory-core` in reverse order.
2. Keep API stable by falling back to:
   - `persist_stats: null`
   - existing memory snapshot/commitment routes unchanged.
3. PG structured tables are additive; rollback does not require data deletion.

## 8. Backend/Deploy Notes

1. No required env switch for baseline memory routes.
2. In PG mode, monitor:
   - `flushErrors`
   - `lastErrorAt`
   - `lastErrorMessage`
3. For interval-based observation, call:
   - `POST /api/v1/memory/persist-stats/reset`
   - then sample `GET /api/v1/memory/persist-stats`

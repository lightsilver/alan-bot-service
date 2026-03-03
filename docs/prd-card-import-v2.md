# PRD: Card Import/Creation V2

> Version: 2.0
> Status: Draft
> Author: Claude
> Date: 2026-03-03
> Branch: `feat/card-import-v2`

## 1. Revision Background

The `card-import` module (v1) successfully imports SillyTavern V2 character cards into Alan workspaces. However, field auditing reveals **3 confirmed bugs** and **7 PRD coverage gaps** that cause data loss and suboptimal cold-start behavior.

### 1.1 Confirmed Bugs

| ID | Severity | Summary | Root Cause |
|----|----------|---------|------------|
| B1 | **Critical** | WI entries silently dropped for cards using object-dict format | `mapper.ts:53` checks `.entries?.length` — fails for `{ "0": {...}, "1": {...} }` |
| B2 | **High** | Keys stored as single string instead of array | `mapper.ts:129` passes `raw.keys` through without normalization; comma-separated strings treated as one key |
| B3 | **Medium** | `whole_words` and `regex` fields not mapped | `STCardWIEntry` type and `mapWIEntry()` omit these fields; `WIEntry` supports them |

### 1.2 PRD Coverage Gaps

| ID | Gap | Impact |
|----|-----|--------|
| G1 | `emotion_state.md` not initialized from card baseline | Cold-start: all dimensions 0.5 regardless of character personality |
| G2 | `SOUL.md` always in English | `import-llm.ts:37` hardcodes "Written in English"; ignores `detected_language` |
| G3 | `extensions` beyond `behavioral_engine` silently dropped | Cards with custom extensions lose all non-behavioral data |
| G4 | `behavioral_engine` has no default values | Missing fields cause undefined references in emotion/impulse engines |
| G5 | `character_book` metadata lost | `name`, `scan_depth`, `token_budget`, `recursive_scanning` not persisted |
| G6 | No import report | Caller cannot distinguish "0 WI" from "WI parse failed" |
| G7 | `resetCharacterSessionState` hardcodes 0.5 neutral | Should use the active card's emotion baseline, not flat neutral |

### 1.3 Double-Invocation Bug

`cards.ts` upload route calls `importCard()` which internally invokes `callImportLLM()` (line 71), then the route calls `callImportLLM()` again (line 94). The activate route correctly avoids this by not passing `alanConfig` to `importCard()`. The upload route should follow the same pattern.

---

## 2. Goals & Non-Goals

### Goals
- Fix all 3 WI bugs (zero data loss on import)
- Close all 7 PRD gaps
- Fix the double-invocation bug
- Add card creation from scratch
- Add card export (workspace → STCardV2 JSON)
- Add worldbook single-entry CRUD
- Extract shared WI utilities to avoid code duplication between `mapper.ts` and `worldbooks.ts`

### Non-Goals
- V3 card spec support (CCV3 / Chara Card V3)
- PNG embedding/encoding on export (JSON-only export)
- Card-to-card migration tooling
- Multi-workspace card sharing
- UI/dashboard for card management (API-only)

---

## 3. User Stories

| # | As a... | I want to... | So that... |
|---|---------|-------------|------------|
| U1 | Bot operator | Import any ST V2 card and have all WI entries preserved | I don't lose world info when the card uses object-dict format |
| U2 | Bot operator | See the bot start with personality-appropriate emotions | A cheerful character doesn't start at flat 0.5 across all dimensions |
| U3 | Bot operator | Get a clear import report showing what was imported/skipped | I can verify the import succeeded and debug issues |
| U4 | Card author | Create a card from scratch via API | I can build characters without external tooling |
| U5 | Card author | Export a workspace back to ST V2 JSON | I can share or back up my character cards |
| U6 | Bot operator | CRUD individual worldbook entries via API | I can fine-tune world info without re-uploading the entire worldbook |

---

## 4. Bug Fix Specifications

### B1: Entries Object-Dict Format

**Location**: `mapper.ts:53`

**Current code**:
```typescript
if (card.character_book?.entries?.length) {
  // iterates card.character_book.entries as array
}
```

**Problem**: ST cards may use `{ entries: { "0": {...}, "1": {...} } }` (object-dict). The `.length` check fails for objects, dropping all WI entries silently.

**Fix**: Extract `extractRawEntries()` and `normalizeKeys()` from `worldbooks.ts` into a shared `card-import/wi-utils.ts` module. Use `extractRawEntries()` in `mapCard()` to handle both array and object-dict formats.

**Shared module** (`card-import/wi-utils.ts`):
```typescript
export function extractRawEntries(book: unknown): RawWIEntry[] { ... }
export function normalizeKeys(keys: string[] | string | undefined): string[] { ... }
export function mapSelectiveLogic(logic: number | string | undefined): WIEntry['selective_logic'] { ... }
```

Both `mapper.ts` and `worldbooks.ts` will import from this shared module.

### B2: Keys Not Normalized

**Location**: `mapper.ts:129`

**Current code**:
```typescript
keys: raw.keys,
secondary_keys: raw.secondary_keys,
```

**Problem**: `raw.keys` can be:
- `string[]` — correct, no action needed
- `string` (comma-separated) — e.g. `"sword, weapon, blade"` — stored as single-element array `["sword, weapon, blade"]`
- `undefined` — should produce `[]`

**Fix**: Apply `normalizeKeys()` to both `keys` and `secondary_keys`:
```typescript
keys: normalizeKeys(raw.keys),
secondary_keys: normalizeKeys(raw.secondary_keys) || undefined,
```

### B3: Missing `whole_words` and `regex`

**Location**: `mapper.ts:121-149` and `types.ts:8-28`

**Fix**:
1. Add `whole_words?: boolean` and `regex?: boolean` to `STCardWIEntry` type
2. Map them in `mapWIEntry()`:
```typescript
whole_words: raw.whole_words,
regex: raw.regex,
```

---

## 5. PRD Gap Fix Specifications

### G1: Emotion State Initialization from Card Baseline

**Problem**: `resetCharacterSessionState()` in `cards.ts` always calls `makeEmotionState(0.5)`, producing flat neutral emotions. The card's `behavioral_engine.emotion_baseline` and the LLM-generated `emotion_baseline` are both ignored.

**Fix**: After `callImportLLM()` completes in the upload/activate route:

1. Read `behavioral_engine.emotion_baseline` from card extensions (static source)
2. If `callImportLLM()` returned a result, use its `emotion_baseline` (LLM-calibrated source)
3. Priority: LLM result > card extension > flat 0.5

New function in `card-import/index.ts`:
```typescript
export function buildEmotionBaseline(
  behavioralEngine?: BehavioralEngineConfig,
  llmBaseline?: Partial<Record<EmotionDimension, number>>,
): EmotionState {
  const base = makeEmotionState(0.5); // all 0.5
  // Apply card extension baseline
  if (behavioralEngine?.emotion_baseline) {
    for (const [dim, val] of Object.entries(behavioralEngine.emotion_baseline)) {
      if (typeof val === 'number') base[dim as EmotionDimension] = val;
    }
  }
  // Override with LLM-calibrated values (higher priority)
  if (llmBaseline) {
    for (const [dim, val] of Object.entries(llmBaseline)) {
      if (typeof val === 'number') base[dim as EmotionDimension] = val;
    }
  }
  return base;
}
```

Update `resetCharacterSessionState()` to accept an optional baseline parameter.

### G2: SOUL.md Language

**Problem**: `import-llm.ts` tool description hardcodes "Written in English" for `soul_description`. For Chinese/Japanese characters, the SOUL.md should be in the detected language.

**Fix**: Make the tool description dynamic based on `detected_language` from `card-data.json`:
```typescript
soul_description: {
  type: 'string',
  description: lang === 'zh'
    ? '用中文写的简短行为指南（SOUL.md），描述角色的行为方式、反应模式和说话风格。'
    : lang === 'ja'
    ? 'このキャラクターの行動ガイド（SOUL.md）。話し方、感情的な傾向、関係性スタイル。日本語で。'
    : 'A brief behavioral guide (SOUL.md) describing how this character should behave, react, and speak. Written in English.',
},
```

Also update `impulse_narrative` description to explicitly mention using the character's detected language.

### G3: Extensions Persistence

**Problem**: Only `behavioral_engine` is extracted from `card.extensions`; all other extension keys are discarded.

**Fix**: Add `persistExtensions()` in `mapper.ts`:
```typescript
export function persistExtensions(
  extensions: Record<string, unknown> | undefined,
  workspacePath: string,
): void {
  if (!extensions) return;
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'extensions.json'),
    JSON.stringify(extensions, null, 2),
    'utf-8',
  );
}
```

Called from `importCard()` after `mapCard()`. The full extensions object (including `behavioral_engine`) is persisted for round-trip fidelity. Export reads this file to reconstruct `extensions`.

### G4: Behavioral Engine Defaults

**Problem**: Cards without `behavioral_engine` or with partial configs cause `undefined` field accesses in the emotion calculator and impulse decision engine.

**Fix**: New file `card-import/defaults.ts`:
```typescript
import type { BehavioralEngineConfig } from './types.js';

const DEFAULTS: BehavioralEngineConfig = {
  schema_version: '1.0',
  emotion_baseline: {
    joy: 0.5,
    sadness: 0.3,
    anger: 0.2,
    anxiety: 0.3,
    longing: 0.3,
    trust: 0.5,
  },
  sensitivity: {
    joy: 1.0,
    sadness: 1.0,
    anger: 1.0,
    anxiety: 1.0,
    longing: 1.0,
    trust: 1.0,
  },
  thresholds: {
    fire: 0.6,
    suppress_ceiling: 0.3,
  },
  emotion_templates: {},
  custom_emotions: {},
};

export function applyDefaults(
  config?: Partial<BehavioralEngineConfig>,
): BehavioralEngineConfig {
  return {
    schema_version: config?.schema_version ?? DEFAULTS.schema_version,
    emotion_baseline: { ...DEFAULTS.emotion_baseline, ...config?.emotion_baseline },
    sensitivity: { ...DEFAULTS.sensitivity, ...config?.sensitivity },
    thresholds: { ...DEFAULTS.thresholds, ...config?.thresholds },
    emotion_templates: { ...DEFAULTS.emotion_templates, ...config?.emotion_templates },
    custom_emotions: { ...DEFAULTS.custom_emotions, ...config?.custom_emotions },
  };
}
```

Called in `importCard()` before returning — ensures `behavioral_engine` in `ImportResult` is always fully populated.

### G5: Character Book Metadata

**Problem**: `character_book.name`, `scan_depth`, `token_budget`, `recursive_scanning` are available in `STCardCharacterBook` but never persisted.

**Fix**: Include character_book metadata in `card-data.json`:
```typescript
// In persistCardData()
const data = {
  ...existingFields,
  character_book_meta: card.character_book ? {
    name: card.character_book.name,
    description: card.character_book.description,
    scan_depth: card.character_book.scan_depth,
    token_budget: card.character_book.token_budget,
    recursive_scanning: card.character_book.recursive_scanning,
  } : undefined,
};
```

No new table needed — this data is informational and used during export.

### G6: Import Report

**Problem**: `ImportResult` has `wi_count` but no breakdown of what happened during import. The caller cannot distinguish "0 WI entries in card" from "WI parse failed silently".

**Fix**: Add `ImportReport` to `types.ts`:
```typescript
export interface ImportReport {
  wi_total_in_card: number;    // entries found in character_book
  wi_imported: number;          // entries successfully stored
  wi_skipped: number;           // entries skipped (no keys or empty content)
  fields_mapped: string[];      // list of mapped file paths
  warnings: string[];           // non-fatal issues encountered
}

export interface ImportResult {
  // ... existing fields ...
  report: ImportReport;
}
```

Populated during `mapCard()` and returned through `importCard()`.

### G7: Reset with Card Baseline

**Problem**: `resetCharacterSessionState()` in `cards.ts:68` creates flat 0.5 state:
```typescript
const neutral = makeEmotionState(0.5);
```

**Fix**: Accept optional `baseline` parameter:
```typescript
export function resetCharacterSessionState(
  engine: AlanEngine,
  baseline?: EmotionState,
): void {
  const initial = baseline ?? makeEmotionState(0.5);
  // ... write snapshot with initial as both current and baseline ...
}
```

The upload/activate routes compute baseline via `buildEmotionBaseline()` (G1) and pass it here.

---

## 6. New Features

### F1: Card Creation Endpoint

**`POST /admin/cards/create`**

Create a card from structured input (no file upload needed).

**Request body** (JSON):
```json
{
  "name": "Character Name",
  "description": "Character description...",
  "personality": "Personality traits...",
  "scenario": "Setting/scenario...",
  "first_mes": "First greeting message...",
  "alternate_greetings": ["Alt greeting 1"],
  "system_prompt": "Optional system prompt...",
  "post_history_instructions": "Optional instructions...",
  "mes_example": "Optional example messages...",
  "creator_notes": "Optional notes...",
  "tags": ["tag1", "tag2"],
  "character_book": {
    "entries": [...]
  },
  "extensions": {
    "behavioral_engine": { ... }
  }
}
```

**Flow**:
1. Validate required fields (`name`, `description`)
2. Construct `STCardV2` object
3. Save as JSON to `internal/cards/{uuid}.json`
4. Call `importCard()` with the saved file
5. Run Import LLM if config available
6. Apply emotion baseline
7. Return standard import response

**Response**: Same as upload endpoint.

### F2: Card Export Endpoint

**`GET /admin/cards/:id/export`**

Reconstruct an ST Card V2 JSON from workspace state.

**Flow**:
1. Read `IDENTITY.md` → parse `name`, `description`, `personality`, `scenario`
2. Read `internal/card-data.json` → `system_prompt`, `post_history_instructions`, `mes_example`
3. Read `internal/greetings.json` → `first_mes` + `alternate_greetings`
4. Read SQLite `wi_entries` where `id LIKE 'wi-%'` → reconstruct `character_book.entries`
5. Read `internal/extensions.json` → `extensions` (includes `behavioral_engine`)
6. Read `internal/card-data.json` → `character_book_meta` for book-level metadata
7. Assemble `STCardV2Wrapper` and return as JSON

**New file**: `card-import/export.ts`

```typescript
export function exportCard(workspacePath: string): STCardV2Wrapper { ... }
```

**Response**: `application/json` with `Content-Disposition: attachment; filename="{name}.json"`.

### F3: Worldbook Single-Entry CRUD

Added to `worldbooks.ts`:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/admin/worldbooks/:id/entries` | List all entries for a worldbook |
| `GET` | `/admin/worldbooks/:id/entries/:entryIdx` | Get a single entry |
| `POST` | `/admin/worldbooks/:id/entries` | Add a new entry |
| `PUT` | `/admin/worldbooks/:id/entries/:entryIdx` | Update an entry |
| `DELETE` | `/admin/worldbooks/:id/entries/:entryIdx` | Delete an entry |

Entry IDs follow the existing `wb-{worldbookId}-{idx}` pattern. New entries are appended with `idx = max_existing + 1`.

### F4: Worldbook-Card Association

**New endpoints**:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/admin/cards/:cardId/worldbooks/:wbId/link` | Associate a worldbook with a card |
| `DELETE` | `/admin/cards/:cardId/worldbooks/:wbId/link` | Remove association |
| `GET` | `/admin/cards/:cardId/worldbooks` | List associated worldbooks |

**Storage**: `internal/cards/{cardId}/linked-worldbooks.json`:
```json
{ "worldbook_ids": ["uuid1", "uuid2"] }
```

When a card is activated, its linked worldbooks are also activated (set `active: true` in worldbook manifest). This is a convenience feature — the underlying activate API on worldbooks still works independently.

---

## 7. Shared WI Utilities

### New file: `card-import/wi-utils.ts`

Extracted from `worldbooks.ts` to eliminate duplication:

```typescript
/** Raw WI entry as found in card JSON or worldbook JSON */
export type RawWIEntry = {
  keys?: string[] | string;
  secondary_keys?: string[] | string;
  content?: string;
  comment?: string;
  selective_logic?: number | 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL';
  constant?: boolean;
  enabled?: boolean;
  position?: number;
  depth?: number;
  order?: number;
  weight?: number;
  probability?: number;
  sticky?: number;
  cooldown?: number;
  delay?: number;
  group?: string;
  scan_depth?: number;
  case_sensitive?: boolean;
  whole_words?: boolean;
  regex?: boolean;
  extensions?: Record<string, unknown>;
};

export function normalizeKeys(keys: string[] | string | undefined): string[] { ... }
export function mapSelectiveLogic(logic: RawWIEntry['selective_logic']): WIEntry['selective_logic'] { ... }
export function extractRawEntries(book: unknown): RawWIEntry[] { ... }
```

After extraction, `worldbooks.ts` imports these from `wi-utils.ts` and `mapper.ts` uses them for card WI import.

---

## 8. Data Model Changes

### 8.1 New Files (per workspace)

| File | Content | Created by |
|------|---------|-----------|
| `internal/extensions.json` | Full card extensions object | `persistExtensions()` |
| `internal/cards/{id}/linked-worldbooks.json` | Worldbook association list | F4 link API |

### 8.2 Modified Files

| File | Change |
|------|--------|
| `internal/card-data.json` | Add `character_book_meta` field |
| `emotion_state.md` | Now initialized from card/LLM baseline instead of flat 0.5 |

### 8.3 Type Changes

| File | Change |
|------|--------|
| `types.ts` | Add `whole_words`, `regex` to `STCardWIEntry` |
| `types.ts` | Add `ImportReport` interface |
| `types.ts` | Add `report` field to `ImportResult` |

### 8.4 No SQLite Migration Required

All new data is stored as JSON files. WI entries continue using the existing `wi_entries` table schema (which already has `whole_words` and `regex` columns via `WIEntry`).

---

## 9. Implementation Plan

### Phase 0: Shared Utilities (P0)

1. Create `card-import/wi-utils.ts` with `extractRawEntries()`, `normalizeKeys()`, `mapSelectiveLogic()`, `RawWIEntry` type
2. Update `worldbooks.ts` to import from `wi-utils.ts`
3. Verify existing worldbook tests still pass

### Phase 1: Bug Fixes (P0)

4. Add `whole_words`, `regex` to `STCardWIEntry` type
5. Update `mapWIEntry()` to use `normalizeKeys()`, `mapSelectiveLogic()`, and map `whole_words`/`regex`
6. Update `mapCard()` to use `extractRawEntries()` instead of `.entries?.length`
7. Fix double `callImportLLM()` invocation in upload route
8. Add test cases for object-dict entries, comma-separated keys, whole_words/regex

### Phase 2: PRD Gap Fixes (P1)

9. Create `card-import/defaults.ts` with `applyDefaults()`
10. Add `persistExtensions()` to `mapper.ts`
11. Update `persistCardData()` to include `character_book_meta`
12. Add `ImportReport` to types and populate in `mapCard()` / `importCard()`
13. Create `buildEmotionBaseline()` in `card-import/index.ts`
14. Update `callImportLLM()` for language-aware SOUL.md
15. Update `resetCharacterSessionState()` to accept baseline
16. Wire everything in upload/activate routes

### Phase 3: New Features (P2)

17. Create `card-import/export.ts` with `exportCard()`
18. Add `POST /admin/cards/create` route
19. Add `GET /admin/cards/:id/export` route
20. Add worldbook single-entry CRUD routes
21. Add worldbook-card link/unlink routes

### Phase 4: Tests

22. Unit tests for `wi-utils.ts` (normalizeKeys, extractRawEntries, mapSelectiveLogic)
23. Unit tests for `defaults.ts` (applyDefaults)
24. Unit tests for `export.ts` (round-trip: import → export → re-import)
25. Integration tests for emotion baseline initialization
26. Integration tests for card creation endpoint
27. Integration tests for worldbook CRUD

---

## 10. Test Plan

### 10.1 Unit Tests

| Test | Input | Expected |
|------|-------|----------|
| `normalizeKeys` with string | `"sword, weapon, blade"` | `["sword", "weapon", "blade"]` |
| `normalizeKeys` with array | `["sword", "weapon"]` | `["sword", "weapon"]` |
| `normalizeKeys` with undefined | `undefined` | `[]` |
| `extractRawEntries` with array | `{ entries: [{...}] }` | Array of entries |
| `extractRawEntries` with object-dict | `{ entries: { "0": {...} } }` | Array of entries |
| `extractRawEntries` with nested | `{ character_book: { entries: [...] } }` | Array of entries |
| `mapSelectiveLogic` numeric | `0` | `'AND_ANY'` |
| `mapSelectiveLogic` string | `'NOT_ALL'` | `'NOT_ALL'` |
| `applyDefaults` empty | `undefined` | Full defaults object |
| `applyDefaults` partial | `{ thresholds: { fire: 0.8 } }` | Merged with defaults |
| Import card with `whole_words: true` | Card JSON | WI entry has `whole_words: true` |
| Import card with `regex: true` | Card JSON | WI entry has `regex: true` |
| Import card with object-dict WI | Card JSON | WI entries correctly imported |
| Import card with comma keys | `keys: "a, b, c"` | `keys: ["a", "b", "c"]` |

### 10.2 Integration Tests

| Test | Scenario | Verification |
|------|----------|-------------|
| Emotion baseline init | Import card with `emotion_baseline.joy: 0.8` | `emotion_state.md` has `joy: 0.800` in baseline |
| SOUL.md language (zh) | Import Chinese card | SOUL.md content is in Chinese |
| Extensions round-trip | Import card with custom extensions → export | Extensions preserved |
| Card create → export | Create via API → export | Exported JSON matches input |
| Worldbook entry CRUD | Add, read, update, delete entry | Entry state correct at each step |
| Import report | Import card with 10 entries, 2 invalid | Report: total=10, imported=8, skipped=2 |
| Double-invocation fix | Upload card with alanConfig | `callImportLLM` called exactly once |

### 10.3 Edge Cases

- Card with no `character_book` field at all
- Card with empty `entries: {}`
- Card with `entries: []` (empty array)
- Card with `behavioral_engine` but no `emotion_baseline`
- Card with unknown extension keys
- Export of workspace with no WI entries
- Card creation with minimal fields (name + description only)

---

## 11. Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Breaking existing imports | Low | High | All existing tests must pass; new tests added before code changes |
| Emotion baseline regression | Medium | Medium | Read-back verification in `EmotionStateStore.write()` catches corruption |
| Worldbooks.ts refactor breaks routes | Low | High | Extract utilities first, run tests, then modify mapper |
| Import LLM language mismatch | Low | Low | Fallback to English if detection uncertain |
| Export fidelity loss | Medium | Medium | Round-trip test: import → export → reimport → compare |

---

## 12. File Change Summary

### New Files
- `src/card-import/wi-utils.ts` — Shared WI utility functions
- `src/card-import/defaults.ts` — BehavioralEngine defaults
- `src/card-import/export.ts` — Card export logic

### Modified Files
- `src/card-import/types.ts` — Add `whole_words`/`regex` to `STCardWIEntry`, add `ImportReport`
- `src/card-import/mapper.ts` — Use `wi-utils`, fix WI mapping, add `persistExtensions()`
- `src/card-import/index.ts` — Add `buildEmotionBaseline()`, wire extensions/report/defaults
- `src/card-import/import-llm.ts` — Language-aware tool descriptions
- `src/server/routes/cards.ts` — Fix double invocation, add create/export routes, fix reset
- `src/server/routes/worldbooks.ts` — Import from `wi-utils.ts`, add entry CRUD
- `src/card-import/__tests__/card-import.test.ts` — Expanded test coverage

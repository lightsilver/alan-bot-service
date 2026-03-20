# Plan: Alan JSON — Native Compiled Card Format

## Context

ST json 是"源码"，经过 import pipeline 产生 workspace 文件（IDENTITY.md, SOUL.md, IMPULSE.md, card-data.json, extensions.json, greetings.json, wi_entries in SQLite, emotion_state.md）。这个过程涉及 LLM 调用和 embedding API。

**Alan json 是"编译产物"**——把 import 产出的所有状态打包成一个 JSON，加载时直接写文件 + 插 SQLite，零 LLM 调用、零 embedding API。对引擎而言两者等价。

已有 `exportCard()` 导出回 ST 格式（`src/card-import/export.ts`），复用其读 workspace 的模式。

## Current Progress

**Step 1: DONE** — types.ts 已扩展，新增 AlanCardV1, AlanCardWIEntry, ImportResult.from_alan_format
**Step 2: DONE** — alan-format.ts 已创建，exportAlanCard() + importAlanCard() 核心函数

**Remaining Steps: 3, 4, 5**

## Step 3: Integration — `src/card-import/index.ts`

`importCard()` 顶部加 format detection：
```typescript
if (cardPath.endsWith('.json')) {
  try {
    const raw = fs.readFileSync(cardPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed?.spec === 'alan_card_v1') {
      return importAlanCard(parsed, workspacePath);
    }
  } catch { /* fall through */ }
}
// ... existing ST pipeline unchanged
```

加 re-export: `export { exportAlanCard } from './alan-format.js'`

**关键文件参考**:
- `src/card-import/index.ts` — importCard() 函数在 L32，在 `const card = parseCardFile(cardPath)` 之前插入 alan format detection
- `importAlanCard` 从 `./alan-format.js` 导入
- 底部 export 区域 L162-163 加 re-export

## Step 4: Routes — `src/server/routes/cards.ts`

### 4a. 新增 `GET /admin/cards/:id/export-alan`
- 参考现有 `GET /admin/cards/:id/export`（L453-471），调用 `exportAlanCard(ws)` 替代 `exportCard(ws)`
- Content-Disposition: `{name}.alan.json`
- import 来自 `../../card-import/alan-format.js`

### 4b. 修改 upload handler `POST /admin/cards/upload`（L257-320）
检查 `result.from_alan_format`：
- true → 跳过 `callImportLLM()`，跳过 `resetCharacterSessionState()` (alan format 自带 emotion_state.md 和 IMPULSE.md)
- false → 现有逻辑不变
- 注意：仍然需要 `engine.pipeline.invalidateCardDataCache()` 和 `engine.reloadCardRuntime()`

### 4c. 修改 activate handler `POST /admin/cards/:id/activate`（L474-517）
同上逻辑：
- `result.from_alan_format === true` → 跳过 callImportLLM + resetCharacterSessionState
- 但仍需 invalidateCardDataCache + reloadCardRuntime + 更新 manifest

**关键**: cards.ts L14 已有 `import { exportCard } from '../../card-import/export.js'`，需要加 `import { exportAlanCard } from '../../card-import/alan-format.js'`

## Step 5: Tests — `src/card-import/__tests__/alan-format.test.ts` (新文件)

测试用例：
1. export 产出合法 AlanCardV1（spec, wi_entries, all md fields）
2. import 正确 hydrate workspace（所有文件 + SQLite wi_entries）
3. round-trip: export → import → export = 等价（除 compiled_at）
4. format auto-detection: importCard() 对 alan json 走 fast path（result.from_alan_format === true）
5. embedding round-trip: number[] ↔ Float32Array 保真
6. 缺失 SOUL.md 时 export 为空字符串

**测试模式参考**: `src/card-import/__tests__/card-import.test.ts`
- 使用 vitest, tmpDir, beforeEach/afterEach cleanup
- 用 initDatabase + WIStore 做 SQLite 验证
- 写临时文件模拟 workspace

## Schema Reference (已在 types.ts 中实现)

```typescript
interface AlanCardV1 {
  spec: 'alan_card_v1';
  spec_version: '1.0';
  compiled_at: string;
  identity_md: string;
  soul_md: string;
  impulse_md: string;
  emotion_state_md: string;
  card_data: CardData;           // from src/card-import/mapper.ts
  greetings: string[];
  extensions: Record<string, unknown> | null;
  wi_entries: AlanCardWIEntry[];
}
```

## Verification

```bash
npm run build
npx vitest run src/card-import/__tests__/alan-format
npx vitest run  # full suite
```

# Card Generation Guide — 角色卡生成与 PG 落地

更新时间: 2026-03-21

## 1. 概述

Alan 角色卡生成 pipeline 可以从一段自然语言角色描述文本，端到端生成完整的 `AlanCardV1` 角色包。

当前要区分两层输出：

- `AlanCardV1`: runtime canonical package；当前 `generateAlanCard().card`、`POST /api/v1/cards/generate output=full`、`POST /api/v1/cards/create output=full` 和导出的 `.alan.json` 当前都应指向同一份 final card
- `draft_fields`: 供产品壳（如 `soulvai2`）做页面 projection / review 的结构化草稿字段

生成产物包含:

| 字段 | 说明 |
| --- | --- |
| `identity_md` | 角色身份描述 (name + description + personality + scenario) |
| `soul_md` | 行为指南 (说话风格、反应模式、主动触发器、关系阶段、禁忌边界) |
| `impulse_md` | 初始内心独白 + impulse 基线值 |
| `card_data` | 结构化角色数据 (system_prompt, mes_example, character_name, behavioral_engine) |
| `wi_entries` | World Info 知识条目 (含 embedding 向量) |
| `greetings` | 招呼语 (first_mes + alternate_greetings) |
| `extensions` | 扩展配置 (behavioral_engine: emotion_baseline + schema_version) |

当前默认生成策略补充:

- `cards/generate(full)` 与 `cards/create(full)` 产出的 canonical `behavioral_engine` 现在默认带一个基础 `custom_emotions` 种子:
  - `jealousy`
- 当前默认种子配置:
  - `range: [0, 1]`
  - `baseline: 0.2`
  - `projection: anger=0.5, anxiety=0.3, longing=0.2, trust=-0.2`
  - `max_step: 0.08`
- 目的:
  - 让新建卡默认具备可验证的 `custom_emotions` / `custom_deltas` 入口
  - 避免生成链继续输出完全空的 `custom_emotions`

当前 final `AlanCardV1` 还会带出：

- `card_data.behavior_profile`
- `card_data.post_history_instructions`
- 4 条 canonical behavior WI：
  - `behavior:core`
  - `behavior:need-model`
  - `behavior:proactive-model`
  - `behavior:relationship-progression`

## 2. 生成 Pipeline

4 个 LLM 步骤，顺序执行:

```
sourceText
  → [1] extractCharacterFields()  ← fatal，失败则终止
  → [2] generateWorldInfo()       ← non-fatal，失败跳过
  → [3] writeGreetings()          ← non-fatal，失败跳过
  → [4] writeSoul()               ← non-fatal，失败跳过
  → assembleAlanCard()            ← 原始组装结果
  → importAlanCard()              ← 写入 workspace
  → backfillEmbeddings()          ← 可选，为 WI 生成向量
  → exportAlanCard()              ← 导出 final canonical card（含 behavior contract enrichment）
```

代码入口: `src/card-import/generator/index.ts` → `generateAlanCard()`

注意：

- `generateAlanCard().card` 当前已经是 final canonical card，不再是 pre-import raw card
- 如需调试原始组装结果，可查看 `GenerateAlanResult.raw_card`
- 当前真实 gap 仍然存在：
- `generate` 的自由文本路径通常比 `create` 的结构化路径更丰富
- `generateWorldInfo()`、`writeGreetings()`、`writeSoul()` 目前仍是 non-fatal writer
- provider content filter 仍可能让某些 writer 结果变弱
- embedding 也是当前 active hardening 范围的一部分：`cards/create` 不仅要补 richness，还要保证 embedding-enabled 请求下的 WI 向量能生成、返回、落库并进入聊天 runtime
- 下一阶段 hardening 目标已经确定：
  - `cards/create` 要追平 free-text `generate` 的 richness 档位
  - 关键 writer 在 strict create mode 下改为 required
  - 允许 retry，不允许 silent downgrade

## 3. HTTP API

### 3.1 端点

```
POST /api/v1/cards/generate
POST /api/v1/cards/create
GET /api/v1/cards/:id/export-alan
```

认证: `x-service-key` (或 `Authorization: Bearer/Basic`)

### 3.2 请求 body

```json
{
  "text": "角色描述文本",
  "output": "full",
  "include_embeddings": false,
  "export_alan": false
}
```

| 字段 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `text` | `string` | 是 | — | 角色描述文本，支持中/英/日 |
| `output` | `string` | 否 | `"summary"` | `"summary"` 返回摘要；`"full"` 返回完整 AlanCardV1 |
| `include_embeddings` | `boolean` | 否 | `false` | 仅 full 模式。`true` 时 wi_entries 包含 embedding 向量 (可能使响应达到 MB 级) |
| `export_alan` | `boolean` | 否 | `false` | 是否导出 `.alan.json` 到 workspace |

### 3.3 默认模式响应 (summary)

```json
{
  "status": "ok",
  "card": { "id": "uuid", "name": "角色名" },
  "import": {
    "wi_count": 12,
    "detected_language": "zh",
    "greetings": 4,
    "has_soul": true
  },
  "llm_stats": {
    "calls": 4,
    "total_input_tokens": 8000,
    "total_output_tokens": 3200
  }
}
```

### 3.4 Full 模式响应

```json
{
  "status": "ok",
  "manifest_id": "uuid",
  "draft_fields": {
    "name": "角色名",
    "tagline": "卡面短标语",
    "description": "产品面描述",
    "personality": "性格摘要",
    "occupation": "职业/身份标签",
    "scenario": "世界观/场景",
    "interests": ["兴趣1", "兴趣2"],
    "appearance_description": "外观描述",
    "tags": ["标签1", "标签2"],
    "detected_language": "zh"
  },
  "card": {
    "spec": "alan_card_v1",
    "spec_version": "1.0",
    "compiled_at": "2026-03-20T06:35:38.722Z",
    "identity_md": "# 角色名\n## Description\n...",
    "soul_md": "# SOUL.md\n## 核心驱动\n...",
    "impulse_md": "# Impulse\nvalue: 0.300\nfired: false\n...",
    "emotion_state_md": "",
    "card_data": {
      "system_prompt": "",
      "post_history_instructions": "",
      "mes_example": "<START>\n{{char}}: ...",
      "character_name": "角色名",
      "detected_language": "zh",
      "behavioral_engine": {
        "schema_version": "1.0",
        "emotion_baseline": {
          "joy": 0.28,
          "sadness": 0.46,
          "anger": 0.34,
          "anxiety": 0.61,
          "longing": 0.72,
          "trust": 0.22
        }
      }
    },
    "greetings": ["招呼语1", "招呼语2", "招呼语3"],
    "extensions": {
      "behavioral_engine": {
        "schema_version": "1.0",
        "emotion_baseline": { "..." }
      }
    },
    "wi_entries": [
      {
        "id": "wi-0",
        "keys": ["角色名", "别名"],
        "content": "知识条目内容...",
        "group": "角色",
        "enabled": true,
        "embedding": null
      }
    ]
  },
  "llm_stats": {
    "calls": 4,
    "total_input_tokens": 8000,
    "total_output_tokens": 3200
  }
}
```

说明：

- `draft_fields` 只服务于产品页面 projection，不替代 `AlanCardV1`
- `soulvai2` 当前消费模式是：`card` 作为 runtime 真相，`draft_fields` 作为页面一级字段草稿

### 3.4.1 `POST /api/v1/cards/create`

这个端点接受结构化角色字段，而不是自然语言文本。

典型用途：

- `soulvai2` detailed create 的 final submit
- `soulvai2` import create 的 final submit
- `simple` 在用户编辑完一级字段后的最终 canonical compile

当前补充现实：

- `cards/create(full)` 现在已经返回 final canonical card，但这不等于其 richness 已经和离线高质量 free-text baseline 完全对齐
- 下一阶段验收口不再只看 HTTP 成功，而要看这张 final card 进入 `soulvai2` 数据库后导出的 package 是否达到离线 baseline
- 如果目标是对齐 `test-workspace/data/e2e-elon-v2/tenants/default/` 这类含 embedding 的精品卡，调用方还必须显式请求 `include_embeddings=true`

### 3.4.2 `GET /api/v1/cards/:id/export-alan`

这个端点返回某个已保存 manifest 对应的 `.alan.json` draft artifact。

当前用途：

- 产品壳在 preview 阶段先拿到 `manifest_id`
- review 结束后，submit 前通过该端点取回同一份 Alan draft
- 避免在保存前再次重跑整条生成 pipeline

补充约束：

- `include_embeddings=true` 时返回完整 WI 向量
- 不要求该 manifest 对应的 card 仍然是当前 active workspace snapshot

### 3.5 curl 示例

```bash
# 默认模式
curl -X POST http://localhost:7088/api/v1/cards/generate \
  -H "x-service-key: ${ALAN_SERVICE_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"text": "一个温柔的猫娘角色描述..."}'

# Full 模式（不含 embeddings）
curl -X POST http://localhost:7088/api/v1/cards/generate \
  -H "x-service-key: ${ALAN_SERVICE_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"text": "一个温柔的猫娘角色描述...", "output": "full"}'

# Full 模式（含 embeddings）
curl -X POST http://localhost:7088/api/v1/cards/generate \
  -H "x-service-key: ${ALAN_SERVICE_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"text": "一个温柔的猫娘角色描述...", "output": "full", "include_embeddings": true}'
```

### 3.6 v1 响应信封

`/api/v1/*` 层会自动包装为标准信封:

```json
{
  "ok": true,
  "data": { "status": "ok", "card": { "..." }, "..." }
}
```

错误时:

```json
{
  "ok": false,
  "error": { "code": "HTTP_500", "message": "错误信息" }
}
```

## 4. AlanCardV1 数据结构

### 4.1 顶层字段

```typescript
interface AlanCardV1 {
  spec: 'alan_card_v1';
  spec_version: '1.0';
  compiled_at: string;          // ISO8601 编译时间

  identity_md: string;          // Markdown: # Name + Description + Personality + Scenario
  soul_md: string;              // Markdown: 行为指南 (说话风格、反应模式、触发器、关系阶段、禁忌)
  impulse_md: string;           // Markdown: 初始 impulse 状态 + 内心独白
  emotion_state_md: string;     // Markdown: 初始情感状态 (通常为空，由 session reset 生成)

  card_data: CardData;          // 结构化角色数据
  greetings: string[];          // [first_mes, ...alternate_greetings]
  extensions: Record<string, unknown>;  // { behavioral_engine: {...} }

  wi_entries: AlanCardWIEntry[]; // World Info 知识条目
}
```

### 4.2 CardData

```typescript
interface CardData {
  system_prompt: string;
  post_history_instructions: string;
  mes_example: string;
  character_name: string;
  detected_language: string;    // 'zh' | 'en' | 'ja'
  personality?: string;
  scenario?: string;
  behavioral_engine?: {
    schema_version: string;
    emotion_baseline: Partial<Record<EmotionDimension, number>>;
  };
}
```

### 4.3 AlanCardWIEntry

```typescript
interface AlanCardWIEntry {
  id: string;                   // 'wi-0', 'wi-1', ...
  keys: string[];               // 触发关键词
  secondary_keys?: string[];    // AND 逻辑关键词
  content: string;              // 知识内容 (客观第三人称)
  group?: string;               // 分组名
  selective_logic?: 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL';
  enabled: boolean;
  embedding: number[] | null;   // 向量 (float[])，可为 null
  // ... 其他可选字段 (position, depth, order, weight, etc.)
}
```

## 5. PG 落地设计

将 `AlanCardV1` 生成产物持久化到现有 PG schema，使其可被产品路径消费。

> **Schema 说明**: 以下 SQL 示例使用生产 schema `soulvai2`。该 schema 由 `CLAWTI_PG_SCHEMA` 环境变量配置（代码内部用 `clawti.` 前缀，运行时被替换）。

### 5.1 表映射总览

| AlanCardV1 字段 | PG 目标表 | PG 目标列 |
| --- | --- | --- |
| `identity_md` | `alan_profile` | `identity TEXT` |
| `soul_md` | `alan_profile` | `soul TEXT` |
| `card_data` | `alan_profile` | `card_data JSONB` |
| domain/package config | `alan_profile` | `preset JSONB` |
| 多语言版本 | `alan_profile_locale` | `identity, soul, card_data, preset` |
| `wi_entries[]` | `alan_wi_entry` | 每条一行 |
| RuntimeState 初始值 | `alan_behavior_state` | `state JSONB` |
| emotion 初始值 | `alan_private_emotion` | `snapshot JSONB` |

### 5.2 `alan_profile` — 角色静态包

```sql
INSERT INTO clawti.alan_profile (
  workspace_key,
  identity,
  soul,
  card_data,
  preset,
  created_at,
  updated_at
) VALUES (
  $workspace_key,
  -- identity: 直接取 card.identity_md
  $card_identity_md,
  -- soul: 直接取 card.soul_md
  $card_soul_md,
  -- card_data: 直接取 card.card_data 序列化为 JSONB
  $card_data_jsonb,
  -- preset: 配置 domain 和 package class
  jsonb_build_object(
    'runtime_domain_profile', 'companion_safe',
    'package_class', 'generated',
    'external_agent_identity', jsonb_build_object(
      'character_name', $card_data.character_name,
      'detected_language', $card_data.detected_language
    )
  ),
  NOW(),
  NOW()
)
ON CONFLICT (workspace_key) DO UPDATE SET
  identity = EXCLUDED.identity,
  soul = EXCLUDED.soul,
  card_data = EXCLUDED.card_data,
  preset = EXCLUDED.preset,
  updated_at = NOW();
```

### 5.3 `alan_profile_locale` — 多语言角色包

```sql
INSERT INTO clawti.alan_profile_locale (
  workspace_key,
  locale,
  is_source,
  identity,
  soul,
  card_data,
  preset,
  created_at,
  updated_at
) VALUES (
  $workspace_key,
  -- locale: 取 card.card_data.detected_language ('zh' | 'en' | 'ja')
  $detected_language,
  true,       -- 标记为 source locale
  $card_identity_md,
  $card_soul_md,
  $card_data_jsonb,
  $preset_jsonb,
  NOW(),
  NOW()
)
ON CONFLICT (workspace_key, locale) DO UPDATE SET
  identity = EXCLUDED.identity,
  soul = EXCLUDED.soul,
  card_data = EXCLUDED.card_data,
  preset = EXCLUDED.preset,
  is_source = EXCLUDED.is_source,
  updated_at = NOW();
```

### 5.4 `alan_wi_entry` — World Info 知识条目

> **Schema 说明**: 生产环境实际 schema 为 `soulvai2`（由 `CLAWTI_PG_SCHEMA` 环境变量决定，代码中的 `clawti.` 前缀在运行时被替换）。

```sql
-- 先清除旧条目
DELETE FROM soulvai2.alan_wi_entry WHERE workspace_key = $workspace_key;

-- 批量插入新条目
INSERT INTO soulvai2.alan_wi_entry (
  id,
  workspace_key,
  locale,
  keys,
  content,
  constant,
  embedding,
  state_conditions,
  temporal_conditions,
  priority,
  enabled,
  created_at,
  updated_at
) VALUES (
  $wi.id,                    -- 'wi-0', 'wi-1', ...
  $workspace_key,
  $locale,                   -- 'zh' / 'en' / 'ja' / 'source'
  to_jsonb($wi.keys),        -- ["关键词1", "关键词2"]
  $wi.content,               -- 知识条目文本
  false,
  -- embedding: float[] 向量，可为 null
  CASE WHEN $wi.embedding IS NOT NULL
    THEN to_jsonb($wi.embedding)
    ELSE NULL
  END,
  NULL,                       -- state_conditions (可选)
  NULL,                       -- temporal_conditions (可选)
  0,                          -- priority
  $wi.enabled,                -- true
  NOW(),
  NOW()
);
```

### 5.5 `alan_behavior_state` — RuntimeState 初始化

角色首次被用户使用时需要初始化 RuntimeState:

```sql
INSERT INTO clawti.alan_behavior_state (
  workspace_key,
  user_id,
  state,
  schema_version,
  updated_at
) VALUES (
  $workspace_key,
  $user_id,
  jsonb_build_object(
    'schema_version', 1,
    'identity', jsonb_build_object(
      'tenant_id', 'default',
      'character_id', $workspace_key,
      'user_id', $user_id,
      'session_id', gen_random_uuid()::text
    ),
    'temporal_context', jsonb_build_object(
      'last_user_message_at', null,
      'last_character_message_at', null,
      'awaiting_reply_from', 'none',
      'turn_count', 0,
      'cadence_baseline_hours', 6.0,
      'interaction_momentum', 50
    ),
    'relationship_profile', jsonb_build_object(
      'familiarity_score', 20,
      'trust_score', 30,
      'attachment_score', 10,
      'safety_score', 40,
      'initiative_habit', 0,
      'rupture_load', 0,
      'power_dynamic', 0
    ),
    'personality_profile', jsonb_build_object(
      'initiative', 18,
      'inhibition', 82,
      'expressivity', 34,
      'attachment_need', 68,
      'boundary_sensitivity', 62,
      'conflict_reactivity', 27
    ),
    'goal_stack', jsonb_build_object(
      'domain_goals', '["maintain_engagement"]'::jsonb,
      'character_goals', '["preserve_connection"]'::jsonb,
      'turn_goals', '[]'::jsonb
    ),
    'current_emotion_state', jsonb_build_object(
      'valence', 0,
      'arousal', 20,
      'sparse_tags', '{}'::jsonb
    ),
    'cognitive_modifiers', '[]'::jsonb,
    'threshold_overrides', '{}'::jsonb,
    'await_contract', jsonb_build_object('status', 'none')
  ),
  1,
  NOW()
)
ON CONFLICT (workspace_key, user_id) DO NOTHING;
```

注: `personality_profile` 的值应从角色卡的 `behavioral_engine` 或其他元数据推导，上面是通用默认值。

### 5.6 `alan_private_emotion` — 情感基线初始化

```sql
INSERT INTO clawti.alan_private_emotion (
  workspace_key,
  user_id,
  snapshot,
  version,
  updated_at
) VALUES (
  $workspace_key,
  $user_id,
  jsonb_build_object(
    'current', jsonb_build_object(
      'joy', $emotion_baseline.joy,
      'sadness', $emotion_baseline.sadness,
      'trust', $emotion_baseline.trust,
      'anxiety', $emotion_baseline.anxiety,
      'longing', $emotion_baseline.longing,
      'anger', $emotion_baseline.anger
    ),
    'baseline', jsonb_build_object(
      'joy', $emotion_baseline.joy,
      'sadness', $emotion_baseline.sadness,
      'trust', $emotion_baseline.trust,
      'anxiety', $emotion_baseline.anxiety,
      'longing', $emotion_baseline.longing,
      'anger', $emotion_baseline.anger
    )
  ),
  1,
  NOW()
)
ON CONFLICT (workspace_key, user_id) DO NOTHING;
```

`$emotion_baseline` 取自 `card.card_data.behavioral_engine.emotion_baseline`。

### 5.7 完整落地流程

```
1. 调用 `POST /api/v1/cards/generate` 或 `POST /api/v1/cards/create`
2. 从响应中取出 `card` (`AlanCardV1` JSON)
3. 如需页面反显，同时取出 `draft_fields`
4. 产品壳创建或查找自己的角色记录 (`workspace_key`)
5. 写入 `alan_profile` (identity, soul, card_data, preset)
6. 写入 `alan_profile_locale` (source locale)
7. 批量写入 `alan_wi_entry` / 对应产品 WI 表 (带 embedding + locale)
8. 首次用户交互时:
   - 初始化 alan_behavior_state (RuntimeState 默认值)
   - 初始化 alan_private_emotion (emotion baseline)
```

注意:
- Step 4-7 都是角色级静态包操作 (per workspace_key)，只需执行一次
- `alan_wi_entry` 属于静态角色/locale 包的一部分，不是 `(workspace_key, user_id)` 首次交互写入
- 真正的用户级首次交互初始化从 Step 8 开始：
  - `alan_behavior_state(workspace_key, user_id)`
  - `alan_private_emotion(workspace_key, user_id)`
- 当前产品 create 链常见表现为：
  - `soulvai2` 先调用本地 `alan-bot-service`（通常 `7090`）拿到 `AlanCardV1` / draft artifact
  - 再由产品壳把 artifact 投影后写入这些 PG 表
- 当前 public/system fleet operator 路径也可能跳过产品 HTTP create 入口，直接按 package/operator 脚本写入同一批 PG 表；这不改变这里的表级合同

### 5.8 表结构参考

#### `alan_profile`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_key` | `TEXT PK` | FK → vibe_agent |
| `identity` | `TEXT` | identity_md |
| `soul` | `TEXT` | soul_md |
| `card_data` | `JSONB` | character_name, system_prompt, mes_example, detected_language, behavioral_engine |
| `preset` | `JSONB` | runtime_domain_profile, package_class, external_agent_identity |
| `created_at` | `TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | |

#### `alan_profile_locale`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_key` | `TEXT` | FK → vibe_agent |
| `locale` | `TEXT` | 'zh' / 'en' / 'ja' |
| `is_source` | `BOOLEAN` | 是否为源语言 |
| `identity` | `TEXT` | 本地化 identity |
| `soul` | `TEXT` | 本地化 soul |
| `card_data` | `JSONB` | 本地化 card_data |
| `preset` | `JSONB` | |
| PK | `(workspace_key, locale)` | |

#### `alan_wi_entry`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `TEXT PK` | 'wi-0', 'wi-1', ... |
| `workspace_key` | `TEXT` | FK → vibe_agent |
| `locale` | `TEXT` | 'zh' / 'en' / 'ja' / 'source' |
| `keys` | `JSONB` | 触发关键词数组 |
| `content` | `TEXT` | 知识内容 |
| `constant` | `BOOLEAN` | 是否常驻激活 |
| `embedding` | `JSONB` | float[] 向量 |
| `state_conditions` | `JSONB` | 状态条件 (可选) |
| `temporal_conditions` | `JSONB` | 时间条件 (可选) |
| `priority` | `INTEGER` | 优先级 |
| `enabled` | `BOOLEAN` | |

#### `alan_behavior_state`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_key` | `TEXT` | |
| `user_id` | `TEXT` | |
| `state` | `JSONB` | 完整 RuntimeState |
| `schema_version` | `INTEGER` | 当前为 1 |
| `updated_at` | `TIMESTAMPTZ` | |
| PK | `(workspace_key, user_id)` | |

#### `alan_private_emotion`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_key` | `TEXT` | |
| `user_id` | `TEXT` | |
| `snapshot` | `JSONB` | { current, baseline } |
| `version` | `INTEGER` | 递增版本号 |
| `updated_at` | `TIMESTAMPTZ` | |
| PK | `(workspace_key, user_id)` | |

## 6. 相关文档

- `docs/API-REFERENCE.md` §8.2.1 — HTTP API 端点索引
- `docs/ARCHITECTURE.md` §4.5.1 — 架构层面的 pipeline 定位
- `docs/debug/specs/alan-behavior-engine-dev-spec.md` §4 — RuntimeState schema
- `src/card-import/generator/index.ts` — 生成 pipeline 代码入口
- `src/card-import/generator/types.ts` — 所有类型定义

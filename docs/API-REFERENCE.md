# Alan Engine API Reference

更新时间: 2026-04-11

> 本文档受以下文档约束:
> - `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 1. 适用范围

这份文档描述当前真实可用的 HTTP 面，并给出每组 API 的调用链、domain-policy 约束、以及当前仍存在的 transitional debt。

当前要区分两种 base URL 口径:

- 服务独立启动默认监听: `http://localhost:7088`
- 与 `soulvai2` 本地联调栈对接时常见入口: `http://127.0.0.1:7090`

## 2. 架构性说明

### 2.1 主语

API 文档的架构主语是:

- `Alan behavior engine`: 共享内核
- `soulvai2` / `clawti` / `soulvai`: 产品或兼容路径
- `AlanEngine` / `AlanBotEngine` / `SoulvaiEngine`: 当前实现类名

补充:

- `ClawtiEngine` 仍是 `AlanBotEngine` 的 legacy export name
- 下文如果遇到旧表述，语义上都指向当前 `AlanBotEngine` PG 产品适配器

### 2.2 Domain Policy Rule

按 spec:

1. `domain_profile` 是 first-class architecture input
2. 必须在 trigger/S1/planner/S2 前已知
3. 不得从用户文本推断

当前实现状态:

1. `/soulvai2/*` 是当前主产品聊天 consumer；`/clawti/*` 只保留兼容入口角色
2. `/soulvai2/*` 与 `/clawti/*` 当前都支持显式 `domain_profile` 输入，并会在响应中带回 `effective_domain_profile`
3. 未显式提供时，会先读取 `alan_profile.preset.runtime_domain_profile`，再读取 `vibe_agent.metadata.domain_profile` mirror
4. reviewed 最新 14 张活跃 `soulvai2` 卡已初始化为显式 `companion_safe` 绑定
5. `response_locale` 已进入 `/soulvai2/*` 与 `/api/v1/*` 的 PG-scope request metadata，并驱动 locale-aware static profile / WI 选择
6. repo 当前通过 `migrations/004_soulvai2_alan_profile_locale.sql` 提供 canonical localized profile table，并从 `alan_profile` 回填 source locale rows
7. proactive 当前主实现仍是 `/api/v1/proactive/*` 的 PG user-scoped 能力面，供 `soulvai2` 服务端内部调用
8. `migrations/005_deprecate_shared_proactive_tables.sql` 已把 shared proactive 表降级为备份/迁移用途，正常逻辑不再把它们当 fallback 真相源
9. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 的 PG-scope 仍硬编码 `companion_safe`
10. 这是已知架构债，不应被误写成“已完全满足 spec”
11. OpenAI-compatible S2 现已按 model family 选择 token 参数；`gpt-5*` / `o*` 走 `max_completion_tokens`
12. `enable_thinking` 当前只发给需要它的 Qwen family，不再把该字段发送给 GPT-5/o-series

### 2.3 Trace Rule

按 spec，meaningful engine run 应可生成结构化 trace。
因此本文件中涉及聊天、simulate、debug/export 的路径，均默认处于 glass-box contract 之下。

## 3. 认证与作用域

### 3.1 产品路由认证

- `/soulvai2/*`、`/clawti/*`: `x-service-key`, 匹配 `CLAWTI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY`
- `/soulvai/*`: `x-service-key`, 匹配 `SOULVAI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY` 或 `CLAWTI_SERVICE_KEY`
- `/health`、`/soulvai2/health`、`/clawti/health`、`/soulvai/health`: 无认证

### 3.2 `/api/v1/*` 认证

- `/api/v1/health`: 无认证
- 其余 `/api/v1/*`: `serviceKeyAuth`
- 支持:
  - `x-service-key`
  - `Authorization: Bearer ...`
  - `Authorization: Basic ...`

### 3.3 PG scope 命中规则

`/api/v1/*` 中，以下输入会尝试命中当前 PG 产品适配器类:

1. `workspace_key`
2. `product=soulvai2|clawti` + `character_id + user_id`

否则回退到 `AlanEngine` host path 或 Alan-backed admin/debug fallback。

## 4. Effective Domain Profile

### 4.1 目标 contract

最终应由以下来源之一决定 effective `domain_profile`:

1. product binding / character binding
2. control-plane policy resolution
3. explicit trusted runtime configuration

不得由用户消息文本推断。

### 4.2 当前实现状态

- `/soulvai2/*` 与 `/clawti/*`: 显式输入优先，其次读取 `alan_profile.preset.runtime_domain_profile`，再读 `vibe_agent.metadata.domain_profile` mirror，否则回退 `companion_safe`
- `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate`: PG-scope 当前实现直接写死 `companion_safe`
- `/api/v1/debug/behavior/public-life/simulate` 与 `/api/v1/debug/control-plane/runtime`: 支持显式 `domain_profile`
- `/api/v1/debug/control-plane/*`: 支持显式 `domain_profile` 查询，用于调试 bootstrap/runtime parity
- `/v1/messages`: 当前没有显式 domain contract，应视为 compatibility host path

### 4.3 Public-Life Side-Effect Switch

当前聊天链里，`public-life bridge` 是否执行由以下配置决定:

- `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE`
- `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE`

默认:

- `canary + inherit` -> 不执行
- `primary + inherit` -> 执行
- `canary + on` -> 执行
- `primary + off` -> 不执行

### 4.4 Response Locale / Localized Static Package

当前实现里，`response_locale` 是与 domain 独立的一条静态资料选择输入。

- `/soulvai2/chat`、`/soulvai2/chat/stream`、`/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate`、`/api/v1/proactive/check`、`/api/v1/proactive/evaluate` 当前都支持 `response_locale`
- 运行时会优先读取 `alan_profile_locale(locale)` 与 `alan_wi_entry(locale)`；缺 localized row 时退回 source locale / `locale IS NULL`
- `migrations/004_soulvai2_alan_profile_locale.sql` 已把 `soulvai2.alan_profile_locale` 固化为 canonical localized profile table

## 5. 路由家族总表

### 5.1 产品与兼容路由

| Method | Path | 当前实现链路 | 备注 |
| --- | --- | --- | --- |
| `GET` | `/health` | `healthRoutes -> JSON` | 服务健康检查 |
| `POST` | `/v1/messages` | `anthropicRoutes -> AlanEngine.inbox.submit -> AlanEngine.run -> Pipeline.run` | compatibility host path，不是主产品 contract |
| `GET` | `/soulvai2/health` | `createPgChatRoutes -> JSON` | 主产品健康检查 |
| `POST` | `/soulvai2/chat` | `createPgChatRoutes -> resolveWorkspaceKey -> explicit domain input or PG metadata binding -> MessageInbox -> current AlanBotEngine class -> Alan kernel -> PG flush` | 主产品非流式聊天 |
| `POST` | `/soulvai2/chat/stream` | `createPgChatRoutes -> explicit domain input or PG metadata binding -> MessageInbox(hooks) -> current AlanBotEngine class -> Alan kernel -> Anthropic SSE` | 主产品流式聊天 |
| `GET` | `/clawti/health` | `createPgChatRoutes -> deprecated header -> JSON` | 兼容健康检查 |
| `POST` | `/clawti/chat` | `createPgChatRoutes -> deprecated header -> current AlanBotEngine class` | 兼容非流式聊天 |
| `POST` | `/clawti/chat/stream` | `createPgChatRoutes -> deprecated header -> current AlanBotEngine class -> Anthropic SSE` | 兼容流式聊天 |
| `GET` | `/soulvai/health` | `soulvaiRoutes -> JSON` | 旧 soulvai 健康检查 |
| `POST` | `/soulvai/chat` | `soulvaiRoutes -> validate workspace_key -> MessageInbox -> current SoulvaiEngine class` | legacy adapter，reduced kernel parity |
| `POST` | `/soulvai/chat/stream` | `soulvaiRoutes -> MessageInbox(onSystem2Chunk) -> current SoulvaiEngine class -> Anthropic SSE` | legacy adapter，reduced kernel parity |

### 5.2 `/console/*`

| Method | Path | 当前实现链路 | 备注 |
| --- | --- | --- | --- |
| `GET` | `/console/*` | `serviceKeyAuth -> serveStatic(console/dist)` | 控制台前端数据仍然走 `/api/v1/*` |

## 6. 产品路径细化

### 6.1 `POST /v1/messages`

```text
/v1/messages
-> anthropicRoutes()
-> extractUserMessage(messages)
-> AlanEngine.inbox.submit()
-> AlanEngine.run()
-> entry guard / limited entry / Pipeline.run()
-> Anthropic JSON or SSE
```

状态说明:

1. 这是 host compatibility path
2. 当前没有显式 domain binding input
3. 不应作为 `soulvai2` 主 contract 的替代
4. 它允许与主产品链在 prompt 细节上存在有限漂移；merge 判断应优先看 `/soulvai2/*` 与 `/api/v1/*` 的主合同面
5. 只有当漂移破坏 Anthropic-compatible JSON/SSE 基本合同、debug/operator 用法、或真实兼容调用方时，才应把它视为 blocker

### 6.2 `POST /soulvai2/chat`

```text
/soulvai2/chat
-> createPgChatRoutes()
-> x-service-key auth
-> resolveWorkspaceKey()
-> explicit domain input or PG metadata binding
-> MessageInbox.submit()
-> current AlanBotEngine class
-> runtime bootstrap / hydrate
-> Alan kernel admission / pipeline
-> public-life bridge when side effects are allowed
-> delivery / persistence / trace
-> JSON response
```

当前 debt:

1. `domain_profile` 已作为对外 contract 显式输入
2. 自动 domain binding 当前只认 PG 里的明确元数据字段，不做推断
3. reviewed 最新 14 张活跃卡已具备这类字段，但旧卡未必如此
4. 可选 `response_locale` 会进入 request metadata，并驱动 locale-aware static materialization
5. 当前 `soulvai2` caller 还会透传 `metadata.user_name`；PG chat routes 必须保留这类 caller metadata，并与 `response_locale` 合并后再交给 `MessageInbox.submit()`，不能只留下 locale 把 `user_name` 丢掉
6. 当前登录态/guest chat caller 还必须透传 `metadata.session_id`，其值应为 app 当前会话 id；PG runtime 不能回退到 workspace 维度 latest active session 来猜当前会话
7. `soulvai2` 产品侧当前还按“默认单活跃会话”收口：同一 `user_id + agent_id` 在未显式要求开新线程前，应继续最新 active conversation；Alan 侧不能把“多个 active conversation 并存 + latest guess”当成主产品常态
8. static profile 当前优先读 `alan_profile_locale`，没有 localized row 时退回 source locale / legacy `alan_profile`

发布前 gate:

```bash
npm run verify:soulvai2:release-gate
npm run verify:soulvai2:private-state
npm run verify:soulvai2:dual-user-live-proof
```

### 6.3 `POST /soulvai2/chat/stream`

```text
/soulvai2/chat/stream
-> createPgChatRoutes()
-> merge caller metadata + response_locale
-> MessageInbox.submit(hooks)
-> current AlanBotEngine class
-> Alan kernel
-> onSystem2Chunk
-> Anthropic-style SSE
-> optional post-completion segments_complete
```

当前补充现实：

1. 默认仍保留现有 `message_start / content_block_* / message_delta / message_stop` SSE 事件
2. `/soulvai2/chat/stream` 与 `/clawti/chat/stream` 的 PG 主链当前会优先读取 `event.metadata.session_id` 作为 kernel session；调用方若省略该字段，runtime 会退回 latest active session 猜测，存在跨会话污染风险，因此产品 caller 必须显式透传
3. 当前 `ALAN_EXPLICIT_SEGMENT_CONTRACT=true` 的真实口径是：
   - S2 源头文本里，只有 `**double-asterisk**` 包裹的 narration / action beat 会被视为 `narration`
   - 所有未包在 `**...**` 里的用户可见文本默认都按 `dialogue` 处理
   - `Pipeline.run()` 会在 Alan-owned projection point 把这份源头显式 marker 文本解码成 canonical `display_segments`
   - parser 仍保留，但只承担有限兼容职责，不再把“首个 marker 之前的 plain text”默认猜成 narration
4. 当 `ALAN_EXPLICIT_SEGMENT_CONTRACT=true` 且 Alan runtime 已在 `Pipeline.run()` 中产出 canonical `display_segments` 时，stream 还会在 `message_stop` 之后额外发送：
   - `event: segments_complete`
   - payload 包含：
     - `type: "segments_complete"`
     - `segment_source: "explicit"`
     - `display_segments`
5. 当 `ALAN_EXPLICIT_SEGMENT_CONTRACT=false` 时：
   - route 仍会在 `message_stop.display_segments` 中提供 parser fallback 结果
   - 但不会额外发送 `segments_complete`
6. `/api/v1/chat/messages/stream` 当前也遵守同一条规则：
   - gate on + explicit segments -> 发送 `segments_complete`
   - gate off -> 只在最终 `done` payload 中带 `display_segments`

### 6.4 `POST /soulvai/chat`

```text
/soulvai/chat
-> soulvaiRoutes()
-> validate workspace_key
-> MessageInbox.submit()
-> current SoulvaiEngine class
-> reduced-contract pipeline path
-> JSON response
```

状态说明:

1. 它是 legacy compatibility path
2. 当前不是完整的 runtime-state / planner-contract parity path
3. 文档或实现都不应把它写成与 `soulvai2` 完全等价

## 7. `/api/v1/*` 总规则

```text
/api/v1/*
-> serviceKeyAuth
-> apiV1Routes()
-> resolveClawtiScope()
-> if PG scope:
     route-specific domain handling
     -> current AlanBotEngine helper / PG-backed path
   else:
     AlanEngine host path or Alan-backed fallback apps
-> { ok, data | error }
```

补充:

1. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 当前仍是 hard-coded `companion_safe`
2. `/api/v1/debug/control-plane/runtime` 与 `public-life/simulate` 已支持显式 domain 输入

## 8. `/api/v1/*` 端点索引

### 8.1 系统与配置

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | 否 | `apiV1Routes -> uptime/config snapshot` |
| `GET` | `/api/v1/state` | 是 | `resolveClawtiScope -> AlanBotEngine.getDebugStateSnapshot` or Alan fallback |
| `GET` | `/api/v1/schema` | 否 | `apiV1Routes -> buildSchema(engine.config)` |
| `GET` | `/api/v1/config` | 否 | `loadConfigOverrides(ops scope)` |
| `POST` | `/api/v1/config` | 否 | `saveConfigOverrides -> apply runtime overrides` |
| `GET` | `/api/v1/metrics` | 是 | `resolveClawtiScope -> AlanBotEngine.listMetrics` or Alan fallback |

### 8.2 Cards / Presets / Worldbooks / Models

这些仍主要是 Alan-backed ops/admin 路径，不属于已完成的 PG product parity。

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/cards` | 否 | `forward(cardsApp,/admin/cards)` |
| `POST` | `/api/v1/cards/upload` | 否 | `forward(cardsApp,/admin/cards/upload)` |
| `GET` | `/api/v1/cards/:id` | 否 | `forward(cardsApp,/admin/cards/:id)` |
| `POST` | `/api/v1/cards/:id/activate` | 否 | `forward(cardsApp,/admin/cards/:id/activate)` |
| `GET` | `/api/v1/cards/:id/export-alan` | 否 | `forward(cardsApp,/admin/cards/:id/export-alan)` — 返回该 manifest 对应保存下来的 `.alan.json`，可带 `include_embeddings=true` |
| `POST` | `/api/v1/cards/create` | 否 | `forward(cardsApp,/admin/cards/create)` — 支持 `output: 'full'` 返回完整 final AlanCardV1 runtime package |
| `POST` | `/api/v1/cards/generate` | 否 | `forward(cardsApp,/admin/cards/generate)` — 支持 `output: 'full'` 返回完整 final AlanCardV1 |
| `GET` | `/api/v1/presets` | 否 | `forward(presetsApp,/admin/presets)` |
| `POST` | `/api/v1/presets/upload` | 否 | `forward(presetsApp,/admin/presets/upload)` |
| `GET` | `/api/v1/presets/:id` | 否 | `forward(presetsApp,/admin/presets/:id)` |
| `POST` | `/api/v1/presets/:id/activate` | 否 | `forward(presetsApp,/admin/presets/:id/activate)` |
| `POST` | `/api/v1/presets/:id/enable` | 否 | `forward(presetsApp,/admin/presets/:id/enable)` |
| `POST` | `/api/v1/presets/:id/disable` | 否 | `forward(presetsApp,/admin/presets/:id/disable)` |
| `GET` | `/api/v1/worldbooks` | 否 | `forward(worldbooksApp,/admin/worldbooks)` |
| `POST` | `/api/v1/worldbooks/upload` | 否 | `forward(worldbooksApp,/admin/worldbooks/upload)` |
| `GET` | `/api/v1/worldbooks/:id` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id)` |
| `POST` | `/api/v1/worldbooks/:id/activate` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/activate)` |
| `POST` | `/api/v1/worldbooks/:id/enable` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/enable)` |
| `POST` | `/api/v1/worldbooks/:id/disable` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/disable)` |
| `GET` | `/api/v1/models` | 否 | `returns inert registry payload; live S1/S2 selection is env + restart only` |
| `POST` | `/api/v1/models/parse` | 否 | `forward(modelsApp,/models/parse)` |
| `POST` | `/api/v1/models/probe` | 否 | `forward(modelsApp,/models/probe)` |
| `POST` | `/api/v1/models` | 否 | `stores registry metadata only; does not affect live engine until a future explicit restart-based flow exists` |
| `PUT` | `/api/v1/models/active` | 否 | `disabled for live runtime switching; env + restart is authoritative` |
| `DELETE` | `/api/v1/models/:id` | 否 | `delete inert model registry entry` |

### 8.2.1 `POST /api/v1/cards/generate` 详细说明

从自然语言角色描述文本生成完整的 AlanCardV1 角色卡。

请求 body:

```json
{
  "text": "角色描述文本（必填）",
  "output": "summary | full",
  "include_embeddings": false,
  "export_alan": false
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `text` | `string` | 是 | 自然语言角色描述文本 |
| `output` | `string` | 否 | `summary`（默认）返回摘要；`full` 返回完整 AlanCardV1 JSON |
| `include_embeddings` | `boolean` | 否 | 仅 `output=full` 时生效。默认 `false`，WI entries 的 embedding 字段为 null |
| `export_alan` | `boolean` | 否 | 是否同时导出 `.alan.json` 文件到 workspace |

默认模式响应 (201):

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
  "llm_stats": { "calls": 4, "total_input_tokens": 8000, "total_output_tokens": 3200 }
}
```

Full 模式响应 (201):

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
    "impulse_md": "# Impulse\nvalue: 0.300\n...",
    "emotion_state_md": "",
    "card_data": {
      "system_prompt": "...",
      "post_history_instructions": "",
      "mes_example": "...",
      "character_name": "角色名",
      "detected_language": "zh",
      "behavioral_engine": {
        "schema_version": "1.0",
        "emotion_baseline": { "joy": 0.28, "sadness": 0.46, "anxiety": 0.61 }
      }
    },
    "greetings": ["招呼语1", "招呼语2"],
    "extensions": { "behavioral_engine": { "..." } },
    "wi_entries": [
      { "id": "wi-0", "keys": ["keyword"], "content": "...", "embedding": null, "enabled": true }
    ]
  },
  "llm_stats": { "calls": 4, "total_input_tokens": 8000, "total_output_tokens": 3200 }
}
```

说明：

- `card` 是 canonical runtime package
- `draft_fields` 是给产品壳做 projection / draft review 的辅助字段，不替代 `AlanCardV1`
- 当前 `card` 已经包含 behavior contract enrichment：`card_data.behavior_profile`、`card_data.post_history_instructions` 和 4 条 `behavior:*` WI
- 当前 `201` 成功只保证 final canonical card 已返回，不自动保证它已经达到离线精品卡 baseline 的 richness；该部分仍是 active hardening target
- `manifest_id` 当前也是产品壳的 draft handoff 句柄；调用方可以在 review 之后通过 `/api/v1/cards/:id/export-alan` 取回同一张 `.alan.json`，避免在保存前再次重跑生成

### 8.2.2 `POST /api/v1/cards/create` 详细说明

把结构化角色字段编译成完整 `AlanCardV1` runtime package。

典型用途：

- `soulvai2` detailed create 的 final submit
- `soulvai2` import create 的 final submit
- `simple` 在用户编辑完一级字段后的 final canonical compile

请求 body 兼容当前 card create 结构：

```json
{
  "name": "角色名",
  "description": "产品面描述",
  "personality": "性格摘要",
  "scenario": "世界观/场景",
  "first_mes": "主招呼语",
  "mes_example": "<START>...",
  "alternate_greetings": ["招呼语2"],
  "system_prompt": "",
  "post_history_instructions": "",
  "tags": ["标签1"],
  "character_book": [],
  "extensions": {},
  "output": "full"
}
```

`output=summary` 时返回和历史 create/import 摘要一致；`output=full` 时返回完整 `AlanCardV1` runtime package。

当前补充现实：

- `cards/create(full)` 现在已经通过 structured-create 生成路径返回 final canonical card
- 但结构化 create 的 richness 仍可能低于自由文本 `cards/generate(full)` 的高质量离线结果
- 当前产品壳已经可以在 preview/review 阶段保存 `manifest_id`，并在 submit 前通过 `/api/v1/cards/:id/export-alan` 取回同一份 draft artifact；这条 retrieval contract 不会重新运行生成 pipeline
- 下一阶段 hardening 目标是：
  - 关键 writer 改为 strict required
  - provider content-filter 命中时重试
  - 不接受 writer 失败后返回缩水卡
  - 最终以落到 `soulvai2` 数据库并导出的 package 与离线 baseline 的对比为验收口
- 如果调用方希望对齐含 WI embedding 的离线精品卡，必须显式传 `include_embeddings=true`；否则 full 响应里的 `wi_entries[].embedding` 会被清空用于减小 payload

完整使用指南与 PG 落地设计详见 `docs/CARD-GENERATION-GUIDE.md`。

### 8.3 Chat / Session / Public Profile

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/chat/sessions` | 是 | `resolveClawtiScope -> AlanBotEngine.listChatSessions` or Alan fallback |
| `GET` | `/api/v1/chat/history` | 是 | `resolveClawtiScope -> AlanBotEngine.getChatHistory` or Alan fallback |
| `POST` | `/api/v1/chat/messages` | 是 | `resolveClawtiScope -> AlanBotEngine.run(domainProfile='companion_safe' for PG scope) -> response envelope` or `AlanEngine.inbox.submit` |
| `POST` | `/api/v1/chat/messages/stream` | 是 | `resolveClawtiScope -> AlanBotEngine.run(domainProfile='companion_safe' for PG scope, hooks) -> SSE envelope` or Alan SSE |
| `GET` | `/api/v1/public-profile` | 是 | `resolveClawtiScope -> AlanBotEngine.getPublicProfile` or Alan fallback |
| `GET` | `/api/v1/plaza/read` | 是 | `resolveClawtiScope -> AlanBotEngine.getPlazaReadModel` or Alan fallback |

### 8.4 Proactive

当前口径补充:

- 这组路由是当前 `soulvai2` server-to-server 的内部能力面，不是浏览器侧产品主契约
- PG scope 下的读写必须进入 `(workspace_key, user_id)` 维度，不能再回退 shared proactive 表
- `runProactiveCheck` 生成成功后，当前会把 proactive turn 同步持久化到 `vibe_conversation` / `vibe_message`
- proactive runtime 现在会跟踪 `last_user_reply_at`、`unanswered_proactive_count`、`last_proactive_sent_at`、`unanswered_window_start_at`
- 默认 regular budget 是 2 次未回复 proactive；超出后必须满足 backoff 才继续发送，`bootstrap_mode='guest_light'` 可显式绕过这层 suppression
- `POST /api/v1/proactive/messages` 支持可选 `richPayload`；PG 持久化时会落到 `trigger_metadata.rich_payload`，读接口会再投影回 `richPayload`
- PG engine 生成的图片分享型 proactive reply 如果包含 Markdown 图片，会自动构造 `kind='proactive_share'` 的结构化 payload

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/proactive/messages` | 是 | `resolveClawtiScope -> AlanBotEngine.listProactiveMessages` or Alan fallback |
| `GET` | `/api/v1/proactive/status` | 是 | `resolveClawtiScope -> AlanBotEngine.getProactiveStatus` or Alan fallback |
| `POST` | `/api/v1/proactive/check` | 是 | `resolveClawtiScope -> AlanBotEngine.runProactiveCheck -> persist proactive chat turn + queue row` |
| `POST` | `/api/v1/proactive/messages/:id/read` | 是 | `resolveClawtiScope -> AlanBotEngine.markProactiveMessageRead` or Alan fallback |
| `POST` | `/api/v1/proactive/messages/:id/mute` | 是 | `resolveClawtiScope -> AlanBotEngine.muteProactiveMessage` or Alan fallback |
| `POST` | `/api/v1/proactive/messages` | 是 | `resolveClawtiScope -> AlanBotEngine.enqueueProactiveMessage (optional richPayload)` or Alan fallback |
| `GET` | `/api/v1/proactive/policy` | 是 | `resolveClawtiScope -> AlanBotEngine.getProactivePolicyInfo` or Alan fallback |
| `POST` | `/api/v1/proactive/policy` | 是 | `resolveClawtiScope -> AlanBotEngine.updateProactivePolicy` or Alan fallback |
| `POST` | `/api/v1/proactive/policy/reset` | 是 | `resolveClawtiScope -> AlanBotEngine.resetProactivePolicy` or Alan fallback |
| `GET` | `/api/v1/proactive/policy/templates` | 是 | `resolveClawtiScope -> AlanBotEngine.listProactivePolicyTemplates` or Alan fallback |
| `POST` | `/api/v1/proactive/policy/templates/:id/apply` | 是 | `resolveClawtiScope -> AlanBotEngine.applyProactivePolicyTemplate` or Alan fallback |
| `GET` | `/api/v1/proactive/policy/audit` | 是 | `resolveClawtiScope -> AlanBotEngine.getProactivePolicyAudit` or Alan fallback |
| `POST` | `/api/v1/proactive/evaluate` | 是 | `resolveClawtiScope -> AlanBotEngine.evaluateProactiveNow (supports optional bootstrap_mode=guest_light)` or Alan fallback |
| `GET` | `/api/v1/proactive/evaluate` | 是 | `resolveClawtiScope -> AlanBotEngine.evaluateProactiveNow (supports optional bootstrap_mode=guest_light)` or Alan fallback |

### 8.5 Goals

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/goals/state` | 是 | `resolveClawtiScope -> AlanBotEngine.getGoalState` or Alan fallback |
| `GET` | `/api/v1/goals/audit` | 是 | `resolveClawtiScope -> AlanBotEngine.getGoalAudit` or Alan fallback |
| `POST` | `/api/v1/goals/mission` | 是 | `resolveClawtiScope -> AlanBotEngine.setMissionGoals` or Alan fallback |
| `POST` | `/api/v1/goals/mission/clear` | 是 | `resolveClawtiScope -> AlanBotEngine.clearMissionGoals` or Alan fallback |
| `POST` | `/api/v1/goals/mission/swap` | 是 | `resolveClawtiScope -> AlanBotEngine.swapMissionGoals` or Alan fallback |
| `GET` | `/api/v1/goals/config` | 是 | `resolveClawtiScope -> AlanBotEngine.getGoalConfig` or Alan fallback |
| `POST` | `/api/v1/goals/config` | 是 | `resolveClawtiScope -> AlanBotEngine.saveGoalConfig` or Alan fallback |
| `POST` | `/api/v1/goals/config/validate` | 是 | `resolveClawtiScope -> AlanBotEngine.validateGoalConfig` or Alan fallback |

### 8.6 Testing / Memory / Admin

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/testing/reply-mode` | 是 | `resolveClawtiScope -> AlanBotEngine.getReplyTestMode` or Alan fallback |
| `POST` | `/api/v1/testing/reply-mode` | 是 | `resolveClawtiScope -> AlanBotEngine.setReplyTestMode` or Alan fallback |
| `GET` | `/api/v1/memory/commitments` | 是 | `resolveClawtiScope -> AlanBotEngine.listCommitments` or Alan fallback |
| `GET` | `/api/v1/memory/snapshot` | 是 | `resolveClawtiScope -> AlanBotEngine.getStructuredMemorySnapshot` or Alan fallback |
| `GET` | `/api/v1/memory/persist-stats` | 是 | `resolveClawtiScope -> AlanBotEngine.getStructuredMemoryPersistStats` or Alan fallback |
| `POST` | `/api/v1/memory/persist-stats/reset` | 是 | `resolveClawtiScope -> AlanBotEngine.resetStructuredMemoryPersistStats` or Alan fallback |
| `POST` | `/api/v1/memory/commitments/:id/status` | 是 | `resolveClawtiScope -> AlanBotEngine.setCommitmentStatus` or Alan fallback |
| `GET` | `/api/v1/admin/memory-extraction` | 否 | `forward(adminApp,/admin/memory-extraction)` |
| `POST` | `/api/v1/admin/memory-extraction/reload` | 否 | `forward(adminApp,/admin/memory-extraction/reload)` |

### 8.7 Debug / Trace / Control-Plane

| Method | Path | PG scope | 当前实现链路 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/debug/simulate` | 是 | `resolveClawtiScope -> AlanBotEngine.run(domainProfile='companion_safe' for PG scope)` or Alan fallback |
| `POST` | `/api/v1/debug/behavior/public-life/simulate` | 是 | `resolveClawtiScope -> AlanBotEngine.runBehaviorPublicLifeBridge(domain_profile from body)` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/runtime` | 是 | `resolveClawtiScope -> AlanBotEngine.getBehaviorRuntimeControlPlaneDebug(domain_profile from query)` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/public-profile` | 是 | `resolveClawtiScope -> AlanBotEngine.getPublicProfileControlPlaneDebug` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/compare` | 是 | `resolveClawtiScope -> runtime debug + public-profile debug + compareControlPlaneDebugSummaries` or Alan fallback |
| `GET` | `/api/v1/debug/traces` | 是 | `resolveClawtiScope -> AlanBotEngine.listTraces` or Alan fallback |
| `GET` | `/api/v1/debug/traces/:id` | 是 | `resolveClawtiScope -> AlanBotEngine.getTraceById` or Alan fallback |
| `POST` | `/api/v1/debug/wi/explain` | 否 | `forward(debugApp,/debug/wi/explain)` |
| `GET` | `/api/v1/debug/faults` | 是 | `resolveClawtiScope -> AlanBotEngine.getFaultInjectionState` or Alan fallback |
| `POST` | `/api/v1/debug/faults` | 是 | `resolveClawtiScope -> AlanBotEngine.setFaultInjectionState` or Alan fallback |
| `GET` | `/api/v1/debug/faults/presets` | 是 | `apiV1Routes -> FAULT_PRESETS for PG scope` or Alan fallback |
| `POST` | `/api/v1/debug/faults/presets/:id` | 是 | `resolveClawtiScope -> AlanBotEngine.applyFaultPreset` or Alan fallback |
| `GET` | `/api/v1/debug/export` | 是 | `resolveClawtiScope -> AlanBotEngine debug export bundle` or Alan fallback |
| `GET` | `/api/v1/custom-emotions` | 否 | `forward(adminApp,/admin/custom-emotions)` |
| `POST` | `/api/v1/custom-emotions` | 否 | `forward(adminApp,/admin/custom-emotions)` |

## 9. Trace and Control-Plane Notes

### 9.1 Trace Minimum

按 spec，目标 trace contract 至少应覆盖:

- `t0_state`
- `t1_time_sync`
- `t2_event_context`
- `t3_s1_output`
- `t4_planner_output`
- `t5_tool_orchestration`
- `t6_s2_execution`
- `t7_delivery`
- `t8_final_state`

当前文档和实现已经公开了其中一部分能力，但尚未声明“所有路径都完全达到最终层级 parity”。

### 9.2 Control-Plane Minimum

对 runtime/public-profile/control-plane debug 的架构要求是共享这条对象链:

```text
PackageSourceRequest
-> ResolvedPackageSource
-> PolicyResolutionOutput
-> ActivationInputSource
-> RuntimeBootstrapSource
```

### 9.3 Full-Path Evidence and Behavior Runtime Context

从 2026-03-31 起，`TraceStageEnvelope` 新增可选的 `full_path_evidence` 字段，类型为 `FullPathEvidenceSnapshot`。

```typescript
interface FullPathEvidenceSnapshot {
  request_overlay: object       // 本次请求的 runtime overlay 快照
  behavior_state_pre: object    // kernel 执行前的 behavior runtime state 切片
  behavior_state_post: object   // kernel 执行后的 behavior runtime state 切片
  prompt_context: object        // 传入 prompt assembler 的上下文快照
  delivery_projection: object   // display_segments 来源与投影结果
}
```

- 该 snapshot 仅在 full-path 执行链路中填充（`entry_mode="full"` 路径），canary / fallback 路径不填充
- PG-backed 产品主链当前也会填充该 snapshot；`soulvai2` 登录态聊天的 live trace 现在应通过 `AlanBotEngine` / `ClawtiEngine` 适配层看到它
- full-path prompt assembler 现在接收一个 `behaviorRuntimeContext` L3 section，通过 `event.metadata.__behavior_runtime_context` 注入
- `request_overlay.relationship`、`installed_skills`、`active_scenario` 当前都可进入该 prompt section；`full_path_evidence.request_overlay` 继续保留原始 request overlay 取证
- 当前 formatter 还会补入部分 `temporal_context` 提示，例如 `awaiting_reply_from` 与显著的 `interaction_momentum`
- 当前 formatter 也会补入 `cognitive_modifiers` 和 `domain_extensions.creator_adult` 的摘要；这两类字段不再只是 trace-only 分类
- `delivery_projection` 当前至少记录：
  - `segment_source`：`explicit | parser_fallback`
  - `display_segments`
- 当 `ALAN_EXPLICIT_SEGMENT_CONTRACT=true` 时，`Pipeline.run()` 会直接设置 `ActionList.display_segments`
- `segment_source="explicit"` 当前表示：reply 源头遵守了显式 narration marker contract，Alan 在 runtime projection point 将其解码成结构化 `display_segments`
- 当 gate 关闭时，产品 route / engine 持久化仍会回退到 `parseDisplaySegments(reply)`，并在 trace evidence 中把来源标记为 `parser_fallback`
- trace 导出（`GET /api/v1/debug/traces/:id`）会在对应 stage envelope 里携带该 snapshot（如存在）

## 10. 请求示例

### 10.1 `soulvai2` 主聊天

```bash
curl --request POST \
  --url "http://127.0.0.1:7088/soulvai2/chat" \
  --header "x-service-key: ${CLAWTI_SERVICE_KEY}" \
  --header "Content-Type: application/json" \
  --data '{
    "message": "你好",
    "character_id": "agent-uuid",
    "user_id": "user-uuid",
    "response_locale": "en"
  }'
```

说明:

1. 当前已支持显式传 `domain_profile`
2. 未显式传入时，当前实现会先读 `alan_profile.preset.runtime_domain_profile`，再读 metadata mirror，只有缺失时才回退 `companion_safe`
3. 返回体会显式带回 `effective_domain_profile`
4. 可选 `response_locale` 会驱动 locale-aware static profile / WI 选择
5. 自动 domain binding 仍是已知架构债，不代表最终 contract

### 10.2 `api/v1` PG-scope chat

```bash
curl --request POST \
  --url "http://127.0.0.1:7088/api/v1/chat/messages" \
  --header "x-service-key: ${ALAN_SERVICE_KEY}" \
  --header "Content-Type: application/json" \
  --data '{
    "message": "你好",
    "product": "soulvai2",
    "character_id": "agent-uuid",
    "user_id": "user-uuid",
    "response_locale": "en"
  }'
```

说明:

1. 当前 PG-scope chat path 仍会把 domain 处理写死为 `companion_safe`
2. 因此它不能被视为与 `/soulvai2/chat` 完全等价的最终 contract
3. 但 `response_locale` 已经会被透传到 PG engine，因此它在 locale 维度上已经不是纯 legacy 行为

### 10.3 control-plane runtime debug

```bash
curl \
  --header "x-service-key: ${ALAN_SERVICE_KEY}" \
  "http://127.0.0.1:7088/api/v1/debug/control-plane/runtime?product=soulvai2&character_id=agent-uuid&user_id=user-uuid&session_id=session-1&domain_profile=companion_safe"
```

### 10.4 debug export

```bash
curl \
  --header "x-service-key: ${ALAN_SERVICE_KEY}" \
  "http://127.0.0.1:7088/api/v1/debug/export?product=soulvai2&character_id=agent-uuid&user_id=user-uuid"
```

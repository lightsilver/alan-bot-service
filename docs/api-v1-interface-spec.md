# Alan API 接口说明（详细版，v1）

更新时间：2026-03-04  
适用分支：`feat/memory-core`  
适用服务：`alan` 后端 + `dashboard` 前端联调

## 1. 服务与路由约定

Alan 当前包含两层服务：

1. 公网兼容服务（`0.0.0.0:7088`）
- `POST /v1/messages`（Anthropic 兼容接口）

2. 内网管理服务（`127.0.0.1:7089`）
- 调试/管理/API-First 接口（`/api/v1/*`）
- Admin 原始接口（`/admin/*`）
- Debug 原始接口（`/debug/*`）

Dashboard 默认通过 Next.js App Route 代理：

1. 浏览器请求 `http://127.0.0.1:3000/api/v1/*`
2. Next Route Handler 转发到 `http://127.0.0.1:7089/api/v1/*`

生产对接建议直接对接 `/api/v1/*`，不要直接依赖 `/admin/*`。

## 1.1 多用户隔离（调试模式）

`/api/v1/*` 支持轻量租户隔离。后端会按以下优先级识别 tenant：

1. `x-alan-tenant-id`
2. `x-alan-client-id`
3. 客户端 IP（`x-forwarded-for` / `x-real-ip` / `cf-connecting-ip`）

每个 tenant 使用独立 workspace：

`$ALAN_WORKSPACE/tenants/<tenant-id>`

说明：

1. Dashboard 默认会自动下发 `x-alan-client-id`（浏览器持久化 UUID）
2. 浏览器无法直接读取机器 MAC 地址，不建议以 MAC 作为 Web 端唯一标识

## 2. 统一返回结构

## 2.1 普通 JSON 接口

成功：

```json
{
  "ok": true,
  "data": {}
}
```

失败：

```json
{
  "ok": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "message is required",
    "details": {}
  }
}
```

## 2.2 例外：流式接口

`POST /api/v1/chat/messages/stream` 为 SSE，不使用统一 envelope。  
失败时返回普通 JSON（`ok:false`）。

## 3. 错误语义

常见 `error.code`：

1. `BAD_REQUEST`：参数缺失或格式错误（如 `message` 为空）
2. `ENGINE_ERROR`：引擎运行异常（`engine.run` 抛错）
3. `HTTP_4xx/HTTP_5xx`：v1 转发层封装的下游错误

注意：部分业务错误由 `data.status = "error"` 表示（HTTP 200），例如 `models/probe` 无法识别格式时。

## 4. 鉴权与安全

当前本地调试默认无鉴权。上线建议：

1. 在 API Gateway 或反向代理层加鉴权
2. 限制 `7089` 只在内网可访问
3. 禁止在日志中明文记录 `api_key`

## 5. 接口明细（/api/v1）

## 5.1 Health 与运行状态

### 5.1.1 `GET /api/v1/health`

用途：服务存活检查。

响应 `data`：

```json
{
  "status": "ok",
  "agent_id": "alan-default",
  "uptime_s": 1234
}
```

### 5.1.2 `GET /api/v1/state`

用途：聚合调试状态快照。  
来源：转发 `/debug/state`。

响应 `data` 主要字段：

1. `emotion`
2. `impulse`
3. `wi.total`
4. `card`
5. `preset`
6. `session`
7. `models.s1/models.s2/models.registry`
8. `agent_id`
9. `uptime_s`

### 5.1.3 `GET /api/v1/metrics?last=20`

用途：读取最近运行指标。  
查询参数：

1. `last`：可选，默认 `10`

响应 `data`：

```json
{
  "metrics": [],
  "count": 0
}
```

## 5.2 Cards（角色卡）

### 5.2.1 `GET /api/v1/cards`

用途：列出导入过的卡片清单（manifest）。

响应 `data`：

```json
{
  "cards": [
    {
      "id": "uuid",
      "name": "Lyra",
      "file": "uuid.json",
      "detected_language": "zh",
      "wi_count": 12,
      "active": true,
      "imported_at": "2026-03-02T00:00:00.000Z"
    }
  ]
}
```

### 5.2.2 `POST /api/v1/cards/upload`

用途：上传并导入角色卡。  
请求类型：`multipart/form-data`  
字段：

1. `card`：必填，`.png` 或 `.json`

成功响应 `data`：

```json
{
  "status": "ok",
  "card": { "id": "uuid", "name": "Lyra" },
  "import": {
    "wi_count": 12,
    "detected_language": "zh",
    "greetings": 4,
    "has_behavioral_engine": true
  },
  "import_llm": "success"
}
```

### 5.2.3 `GET /api/v1/cards/:id`

用途：读取卡片详情 + 当前工作区关联文件内容。  
响应 `data` 含：

1. manifest 字段（`id/name/active/...`）
2. `files.identity/soul/memory/impulse/emotion_state/card_data/greetings`

### 5.2.4 `POST /api/v1/cards/:id/activate`

用途：切换当前激活卡片并重载运行态。

## 5.3 Presets（预设）

### 5.3.1 `GET /api/v1/presets`

用途：列出预设 manifest。  
字段含 `active`、`enabled`。

### 5.3.2 `POST /api/v1/presets/upload`

请求：`multipart/form-data`，字段 `preset`（`.json`）。  
成功响应 `data`：

```json
{
  "status": "ok",
  "preset": {
    "id": "uuid",
    "source_name": "my-preset",
    "sampler": {},
    "depth_injections": 3,
    "has_prefill": false
  }
}
```

### 5.3.3 `GET /api/v1/presets/:id`

用途：读取预设详情。  
行为：

1. 若该预设为 `active && enabled`，返回处理后的 `preset`
2. 否则返回源文件 `raw`

### 5.3.4 `POST /api/v1/presets/:id/activate`

用途：激活预设（并自动置 `enabled=true`）。

### 5.3.5 `POST /api/v1/presets/:id/enable`

用途：启用预设。若当前 active，则立即生效。

### 5.3.6 `POST /api/v1/presets/:id/disable`

用途：禁用预设。若当前 active，会移除运行时 `preset.json`。

## 5.4 Worldbooks（世界书）

### 5.4.1 `GET /api/v1/worldbooks`

用途：列出世界书 manifest。

### 5.4.2 `POST /api/v1/worldbooks/upload`

请求：`multipart/form-data`，字段 `worldbook`（`.json`）。  
支持常见 ST 结构：

1. `entries: []`
2. `entries: { id: entry }`
3. 嵌套在 `lorebook/worldbook/character_book`

成功响应 `data`：

```json
{
  "status": "ok",
  "worldbook": {
    "id": "uuid",
    "name": "my-worldbook",
    "entry_count": 25
  }
}
```

### 5.4.3 `GET /api/v1/worldbooks/:id`

用途：读取世界书详情（含源 `raw`）。

### 5.4.4 `POST /api/v1/worldbooks/:id/activate`

用途：激活某世界书并自动置 `enabled=true`。  
影响：会同步更新 WI 运行态启用状态。

### 5.4.5 `POST /api/v1/worldbooks/:id/enable`

用途：启用世界书。

### 5.4.6 `POST /api/v1/worldbooks/:id/disable`

用途：禁用世界书。

## 5.5 Models（模型管理）

### 5.5.1 `GET /api/v1/models`

用途：读取模型注册表。

响应 `data`：

```json
{
  "models": [
    {
      "id": "uuid",
      "label": "S1-fast-minimax",
      "base_url": "https://api.siliconflow.cn",
      "api_key": "sk-***",
      "model_id": "Pro/MiniMaxAI/MiniMax-M2.5",
      "role": "s1",
      "api_format": "anthropic",
      "added_at": "2026-03-02T00:00:00.000Z"
    }
  ],
  "active": {
    "s1": "uuid",
    "s2": "uuid"
  }
}
```

### 5.5.2 `POST /api/v1/models/parse`

用途：从粘贴文本自动提取 `base_url/api_key/model/api_format`。  
请求：

```json
{ "text": "curl ... Authorization: Bearer sk-... model=..." }
```

响应 `data` 常见字段：

1. `status`: `"ok"`
2. `base_url`: `string | null`
3. `api_key`: `string | null`
4. `model`: `string | null`
5. `api_format`: `"openai" | "anthropic"`
6. `parser`: `"heuristic"`（当未配置解析 LLM 或解析失败回退）
7. `warning`: 可选

### 5.5.3 `POST /api/v1/models/probe`

用途：连通性测试 + API 格式探测。  
请求：

```json
{
  "base_url": "https://api.siliconflow.cn",
  "api_key": "sk-..."
}
```

成功响应 `data`：

```json
{
  "status": "ok",
  "detected_format": "anthropic",
  "models": ["model-a", "model-b"],
  "test_reply": "hi"
}
```

未识别时可能返回（HTTP 200）：

```json
{
  "status": "error",
  "detected_format": "unknown",
  "error": "Could not detect API format. Check base_url and api_key."
}
```

### 5.5.4 `POST /api/v1/models`

用途：新增模型。  
请求：

```json
{
  "label": "S1-fast-minimax",
  "base_url": "https://api.siliconflow.cn",
  "api_key": "sk-...",
  "model_id": "Pro/MiniMaxAI/MiniMax-M2.5",
  "role": "s1",
  "api_format": "anthropic"
}
```

成功：HTTP 201。

### 5.5.5 `PUT /api/v1/models/active`

用途：切换 active 模型。  
请求：

```json
{
  "role": "s1",
  "id": "model-id"
}
```

限制：模型 `role` 必须与请求 `role` 一致，否则 400。

### 5.5.6 `DELETE /api/v1/models/:id`

用途：删除模型。若被删除模型是 active，会清空 active 引用。

## 5.6 Chat（会话与对话）

### 5.6.1 `GET /api/v1/chat/sessions?limit=20`

用途：获取会话列表。  
响应 `data`：

```json
{
  "sessions": [],
  "count": 0
}
```

### 5.6.2 `GET /api/v1/chat/history?session_id=...&limit=50`

用途：读取聊天历史。  
规则：

1. 传 `session_id`：返回该会话最近消息
2. 不传 `session_id`：返回全局最近消息

### 5.6.3 `POST /api/v1/chat/messages`

用途：非流式对话调用。  
请求：

```json
{
  "message": "你好",
  "trigger": "user_message",
  "timestamp": "2026-03-02T16:00:00.000Z",
  "metadata": {}
}
```

响应 `data`：

1. `trace_id`
2. `decision`
3. `reply`
4. `actions`
5. `impulse`
6. `emotion`
7. `metrics`

### 5.6.4 `POST /api/v1/chat/messages/stream`（SSE）

用途：流式对话调用。  
请求体与非流式相同。

事件序列：

1. `event:start`

```json
{ "type": "start", "trace_id": "...", "decision": "reply" }
```

2. `event:delta`（重复多次）

```json
{ "type": "delta", "text": "..." }
```

3. `event:done`

```json
{
  "type": "done",
  "trace_id": "...",
  "decision": "reply",
  "reply": "...",
  "usage": { "input_tokens": 0, "output_tokens": 0 },
  "actions": [],
  "impulse": {},
  "emotion": {},
  "metrics": {}
}
```

异常事件：

```json
event: error
data: { "message": "..." }
```

## 5.7 Debug（调试）

### 5.7.1 `POST /api/v1/debug/simulate`

用途：手动触发一次引擎执行。  
请求：

```json
{
  "trigger": "cron",
  "content": "[manual test]",
  "timestamp": "2026-03-02T16:00:00.000Z"
}
```

### 5.7.2 `GET /api/v1/debug/traces?last=20`

用途：最近 trace 列表。

### 5.7.3 `GET /api/v1/debug/traces/:id`

用途：trace 详情。

### 5.7.4 `POST /api/v1/debug/wi/explain`

用途：解释 WI 命中过程。  
请求：

```json
{
  "content": "用户输入文本",
  "timestamp": "2026-03-02T16:00:00.000Z",
  "top_k": 20,
  "include_disabled": false
}
```

参数约束：

1. `top_k` 自动裁剪到 `1..50`
2. `timestamp` 必须为合法 ISO8601

### 5.7.5 `GET /api/v1/debug/faults`（debug_mode=true 时可用）

用途：读取 fault injection 状态。

### 5.7.6 `POST /api/v1/debug/faults`（debug_mode=true 时可用）

用途：更新 fault injection 状态。  
请求字段：

1. `reset`
2. `enabled`
3. `force_s1_degraded`
4. `force_s2_degraded`
5. `disable_wi`
6. `extra_latency_ms`
7. `force_decision` (`reply|hesitate|suppress|null`)
8. `force_reply_text`

### 5.7.7 `GET /api/v1/debug/faults/presets`（debug_mode=true 时可用）

用途：读取内置 fault preset 列表。

### 5.7.8 `POST /api/v1/debug/faults/presets/:id`（debug_mode=true 时可用）

用途：应用某个 fault preset。

### 5.7.9 `GET /api/v1/debug/export`（debug_mode=true 时可用）

用途：导出调试快照包。  
查询参数（含边界裁剪）：

1. `metrics_last`：1..500（默认 50）
2. `traces_last`：1..500（默认 50）
3. `sessions_limit`：1..200（默认 20）
4. `messages_limit`：1..2000（默认 200）

## 5.8 Memory（结构化记忆）

### 5.8.1 `GET /api/v1/memory/snapshot`

用途：读取四层结构化记忆快照（facts / episodes / affective / commitments）。

查询参数：

1. `fact_limit`：0..200（默认 6）
2. `episode_limit`：0..200（默认 4）
3. `affective_limit`：0..200（默认 3）
4. `commitment_limit`：0..200（默认 3）
5. `include_persist_stats`：可选布尔值（`1|true|yes|on`）

说明：

1. 默认不返回 `persist_stats` 字段。
2. 当 `include_persist_stats=true` 且当前为 PG memory store 时，返回 PG 持久化统计。
3. SQLite / 不支持统计的 store 返回 `persist_stats: null`。

### 5.8.2 `GET /api/v1/memory/commitments`

用途：读取 commitments 列表。  
查询参数：

1. `status`：`open|done|cancelled|all`（默认 `all`）
2. `limit`：1..200（默认 50）

### 5.8.3 `POST /api/v1/memory/commitments/:id/status`

用途：更新 commitment 状态。  
请求体：

```json
{
  "status": "done",
  "completed_at": "2026-03-04T18:00:00.000Z"
}
```

### 5.8.4 `GET /api/v1/memory/persist-stats`

用途：读取 memory PG 持久化统计（独立于 snapshot 查询参数）。  
响应 `data.persist_stats` 典型字段：

1. `flushAttempts`
2. `flushSuccesses`
3. `flushRuns`（兼容别名，语义等同 `flushSuccesses`）
4. `noOpSkips`
5. `flushErrors`
6. `lastErrorAt`
7. `lastErrorMessage`
8. 各层 `upserts/deletes` 计数

### 5.8.5 `POST /api/v1/memory/persist-stats/reset`

用途：重置内存中的 PG 持久化统计窗口。  
响应 `data`：

```json
{
  "status": "ok",
  "reset": true,
  "persist_stats": {
    "flushAttempts": 0,
    "flushSuccesses": 0,
    "flushRuns": 0
  }
}
```

说明：

1. 当 store 不支持 reset（例如 SQLite）时返回 `reset: false`。
2. 此操作只影响进程内统计，不影响 PG 持久化数据。

## 6. 兼容接口（非 /api/v1）

## 6.1 `POST /v1/messages`（Anthropic 兼容）

用途：外部客户端直接按 Anthropic 协议调用 Alan。  
支持 `stream=true`，返回 Anthropic 风格 SSE 事件：

1. `message_start`
2. `content_block_start`
3. `content_block_delta`
4. `content_block_stop`
5. `message_delta`
6. `message_stop`

## 7. 对接建议

1. 前端聊天优先用流式接口，失败后回退非流式
2. 模型选择流程先 `parse -> probe -> add -> active`
3. `s1` 和 `s2` 使用独立模型记录（role 绑定），避免切换时报 role 不匹配
4. 线上环境关闭或隔离 debug 故障注入接口（`debug_mode=false`）
5. 不在任何日志/截图/文档中明文暴露真实 `api_key`

## 8. 相关文件

1. 路由实现：[src/server/routes/api-v1.ts](../src/server/routes/api-v1.ts)
2. OpenAPI 草稿：[docs/debug-console-api-v1-openapi.yaml](./debug-console-api-v1-openapi.yaml)
3. 请求示例：[docs/debug-console-api-v1-examples.md](./debug-console-api-v1-examples.md)

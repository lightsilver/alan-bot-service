# Alan Engine Integration Guide

更新时间: 2026-03-10

> 吸收并替代:
> - `docs/alan-upgrade-r1-acceptance.md`
> - `docs/api-v1-interface-spec.md`
> - `docs/debug-console-api-v1-examples.md`
> - `docs/debug-console-api-v1-openapi.yaml`
> - `docs/plans/2026-03-05-debug-console-v2-design.md`

## 1. 文档目的

这份文档只回答当前最关键的 3 个问题:

1. 外部流量现在如何进入 Alan 服务
2. 请求如何落到 behavior engine / control-plane / public-life
3. `soulvai2` 如何作为对外产品壳，与 `alan-behavior-engine` 内核协同

最高约束文档:

- `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 2. 正确心智模型

当前系统不是“AlanEngine 对外 + 一些兼容路由”。

正确心智模型是:

1. 单 HTTP 服务面
2. 路由层做 tenant/auth/scope 决策
3. `AlanEngine` / `ClawtiEngine` / `SoulvaiEngine` 作为 engine adapter
4. `behavior/*` / `control-plane/*` / `public-life/*` / `public-profile/*` 作为共享内核和并行子系统

同时要明确 3 个边界:

1. `Behavior Kernel V1` 是私聊行为内核，不等于全部产品
2. `soulvai2` 是当前主对外聊天面，不等于内核本体
3. `workspace/internal/*` 是执行缓存，不是第二个 internal HTTP 服务

## 3. 当前服务面

当前只有一个 listener:

```text
0.0.0.0:${ALAN_PORT:-7088}
```

服务路由族:

- `GET /health`
- `POST /v1/messages`
- `/soulvai2/*`
- `/clawti/*`
- `/soulvai/*`
- `/api/v1/*`
- `/console/*`

不存在第二个独立的 `internalApp`。

## 4. 外部流量总调用链

```text
external client
-> Hono single app
-> tenant middleware
-> auth middleware
-> route family
-> scope resolution
-> engine adapter
-> behavior/control-plane/public-life
-> PG flush or workspace fallback
-> response
```

### 4.1 tenant middleware

入口在 `src/server/app.ts`:

1. 从 `x-alan-tenant-id` / `x-alan-client-id` / IP 解析 tenant
2. 对 `/api/v1/*` 与 `/anthropic` 触发 tenant hydration
3. 为 `AlanEngine` 路径建立 tenant-scoped workspace

这一步主要影响 `AlanEngine` fallback 路径。  
`ClawtiEngine` / `SoulvaiEngine` 仍然按请求 scope 工作。

### 4.2 鉴权

- 产品路由:
  - `/soulvai2/*`、`/clawti/*`: `CLAWTI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY`
  - `/soulvai/*`: `SOULVAI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY` 或 `CLAWTI_SERVICE_KEY`
  - 认证头只认 `x-service-key`
- Ops 路由:
  - `/api/v1/health` 无鉴权
  - 其余 `/api/v1/*`、`/console/*` 走 `serviceKeyAuth`
  - 支持 `x-service-key`、`Authorization: Bearer`、`Authorization: Basic`

## 5. 产品路径如何接入 behavior engine

### 5.1 `POST /v1/messages`

这是 Anthropic compatibility 路径，不是 `soulvai2` 主聊天入口。

调用链:

```text
/v1/messages
-> anthropicRoutes()
-> extractUserMessage(messages)
-> AlanEngine.inbox.submit()
-> AlanEngine.run()
-> entry guard / limited entry / Pipeline.run()
-> Anthropic-compatible JSON or SSE
```

### 5.2 `POST /soulvai2/chat`

这是当前主产品非流式聊天入口。

调用链:

```text
/soulvai2/chat
-> createPgChatRoutes()
-> x-service-key auth
-> resolveWorkspaceKey(character_id, user_id, workspace_key?)
-> MessageInbox.submit()
-> ClawtiEngine.run(workspace_key, event, {
     userId,
     characterId,
     domainProfile,
     responseLocale
   })
-> PG hydrate to runtime workspace
-> behavior-kernel admission / pipeline
-> persist chat/history/emotion/memory/runtime_state/public_life/goals/proactive/traces
-> JSON response
```

关键点:

1. `ClawtiEngine` 是 `soulvai2` 主执行器
2. `workspace_key` 是 canonical scope
3. `kernel_entry` 审计信息已经进入产品聊天返回

### 5.3 `POST /soulvai2/chat/stream`

链路与非流式一致，差异在输出:

```text
MessageInbox.submit(hooks)
-> ClawtiEngine.run(..., hooks)
-> onSystem2Chunk
-> Anthropic-style SSE
```

### 5.4 `/clawti/*`

和 `/soulvai2/*` 是同一条执行链，只是兼容前缀，并带 `X-Deprecated`。

### 5.5 `/soulvai/*`

这是旧产品兼容路径，不是主路径。

调用链:

```text
/soulvai/chat
-> x-service-key auth
-> validate workspace_key
-> MessageInbox.submit()
-> SoulvaiEngine.run(workspace_key, event, hooks?)
-> PG-backed workspace hydrate + pipeline
-> JSON or Anthropic SSE
```

## 6. `/api/v1/*` 如何接到内核

`/api/v1/*` 不是“旧 internal 路由原封不动搬出”。

它现在是聚合层:

```text
/api/v1/*
-> serviceKeyAuth
-> apiV1Routes()
-> resolveClawtiScope()
-> if PG scope resolved:
     ClawtiEngine helper / PG-backed path
   else:
     forward to AlanEngine-backed route family
-> envelope JSON
```

### 6.1 PG scope 命中条件

任一条件满足即可尝试走 PG scope:

1. `workspace_key`
2. `product=soulvai2|clawti` + `character_id + user_id`

### 6.2 当前已接上 PG scope 的能力

当前这些 `/api/v1/*` 能显式走 `ClawtiEngine`:

- chat / sessions / history
- public-profile / plaza
- goals
- proactive
- testing reply-mode
- structured memory / commitments / persist-stats
- debug simulate / traces / faults / control-plane / export
- metrics

### 6.3 当前仍然保留 Alan fallback 的能力

这些仍可能走 `AlanEngine`:

- cards / presets / worldbooks
- 部分 admin helper
- `custom-emotions`
- `memory extraction`
- 未带 PG scope 的 `/api/v1/*` 请求

## 7. 存储与执行边界

### 7.1 PG 是真源

当前主产品路径的持久化真源是 PG:

- chat history / sessions
- emotion / WI / structured memory
- runtime_state
- public_life
- proactive / goals
- traces / metrics / faults
- config overrides / model registry

### 7.2 workspace 是执行缓存

当前 pipeline 和 compiler 仍然依赖 workspace 文件:

- `SOUL.md`
- `IDENTITY.md`
- `IMPULSE.md`
- `internal/card-data.json`
- `internal/models.json`
- `config.json`

正确链路是:

```text
PG hydrate
-> runtime workspace materialize
-> kernel / pipeline execution
-> flush back to PG
```

不是“已经纯 PG”。

## 8. 当前集成结论

### 8.1 对外主路径

`soulvai2` 前端应优先对接:

- `GET /soulvai2/health`
- `POST /soulvai2/chat`
- `POST /soulvai2/chat/stream`

### 8.2 console / dashboard

统一走:

- `/console/*`
- `/api/v1/*`

不要再依赖旧的 `7089/internal` 假设。

### 8.3 历史文档处理结论

以下文档不再保留为独立入口:

- `docs/RELEASE-NOTES-2026-03.md`
- `docs/alan-upgrade-r1-acceptance.md`
- `docs/api-v1-interface-spec.md`
- `docs/debug-console-api-v1-examples.md`
- `docs/debug-console-api-v1-openapi.yaml`
- `docs/plans/2026-03-05-debug-console-v2-design.md`

原因:

1. 它们和当前代码之间已经存在重复甚至冲突
2. 仍然有效的内容已经被吸收到本文件、`docs/ARCHITECTURE.md`、`docs/DEVELOPMENT-PLAN.md`、`docs/API-REFERENCE.md`
3. 纯历史/阶段性说明应由 git history 承担，而不是继续占用主文档入口

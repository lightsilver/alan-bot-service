# Alan Engine Integration Guide

更新时间: 2026-04-11

> 本文档受以下文档约束:
> - `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 1. 文档目的

这份文档回答 4 个问题:

1. 当前外部流量如何进入服务
2. 流量如何进入 `Alan behavior engine`
3. `soulvai2` 如何作为产品壳承接内核
4. 当前实现与行为内核 spec 仍有哪些差距

## 2. 正确心智模型

当前系统应理解为:

```text
single app
-> route/auth/scope layer
-> domain policy layer
-> product/runtime adapter
-> Alan behavior kernel
-> control-plane / public-life / public-profile
-> PG persistence + workspace execution cache
```

关键边界:

1. `Alan behavior engine` 是唯一共享内核主语
2. `soulvai2` / `clawti` / `soulvai` 是产品路径，不是平级内核
3. `AlanEngine` / `AlanBotEngine` / `SoulvaiEngine` 是当前实现类名，不是架构层顶级概念
4. `character-compilation` 与 `public-life/public-profile/plaza` 是上游或并行系统，不等于私聊 kernel
5. `workspace/internal/*` 是执行缓存，不是第二个 HTTP 服务面

## 3. 当前服务面

当前只有一个 listener:

```text
0.0.0.0:${ALAN_PORT:-7088}
```

联调时要区分:

- `7088`: 服务独立启动默认监听
- `7090`: `soulvai2` 本地联调栈常用 backend 端口

对外路由族:

- `GET /health`
- `POST /v1/messages`
- `/soulvai2/*`
- `/clawti/*`
- `/soulvai/*`
- `/api/v1/*`
- `/console/*`

不存在第二个独立的 `internalApp`。

当前产品口径:

- `/soulvai2/*` 是主产品聊天入口
- `/clawti/*` 是兼容入口
- `/api/v1/proactive/*` 是当前 `soulvai2` server-to-server 内部能力面，不把它当浏览器主契约
- chat `display_segments` 当前遵守同一条显式 contract：
  - narration / action beat 必须在源头 reply 中用 `**...**` 显式标记
  - 未包在 `**...**` 里的用户可见文本默认视为 dialogue
  - parser 只保留有限兼容解码职责，不再把 plain text 大范围猜成 narration

## 4. 总调用链

```text
external client
-> single Hono app
-> tenant/auth/scope resolution
-> domain policy binding
-> product/runtime adapter
-> Alan behavior kernel
-> control-plane / public-life / public-profile / persistence
-> response
```

### 4.1 Route/Auth/Scope Layer

这一层负责:

1. tenant 识别与 Alan fallback workspace hydration
2. `x-service-key` / Bearer / Basic 认证
3. `workspace_key` / `character_id + user_id` scope 解析
4. `MessageInbox` 消息合并

### 4.2 Domain Policy Layer

按 `alan-behavior-engine` spec，`domain_profile` 必须在以下步骤之前已知:

1. trigger policy evaluation
2. S1 prompt construction
3. planner act authorization
4. S2 routing
5. hard-boundary enforcement

当前文档口径必须因此统一为:

- `domain_profile` 是一等架构输入
- 产品路径不得靠用户文本推断 domain
- 当前还没显式暴露或绑定 domain 的路径，必须标注为架构债

### 4.3 Product/Runtime Adapter Layer

当前存在 3 个实现宿主类:

- `AlanEngine`: Anthropic compatibility 与 Alan/local fallback host
- `AlanBotEngine`: 当前 `soulvai2` / `clawti` PG 产品适配器类
- `SoulvaiEngine`: 旧 `soulvai` 兼容适配器类

这 3 个类共享的目标不是“多引擎并存”，而是把请求接入同一个 Alan behavior kernel contract。

补充:

- `ClawtiEngine` 仍保留为 legacy export name
- 文档主语统一按 `AlanBotEngine` 书写

## 5. 主要入口调用链

### 5.1 `POST /v1/messages`

这是 Anthropic compatibility 路径，不是 `soulvai2` 主聊天入口。

```text
/v1/messages
-> anthropicRoutes()
-> extractUserMessage(messages)
-> AlanEngine.inbox.submit()
-> AlanEngine.run()
-> behavior-kernel entry guard / limited entry / Pipeline.run()
-> Anthropic-compatible JSON or SSE
```

当前状态:

1. 这是 `AlanEngine` host path，不是 `soulvai2` 产品壳
2. 当前请求 contract 没有显式 `domain_profile`
3. 因此它仍属于兼容/host path，不应被误写成主产品路径
4. 这个接口允许与主产品链在 prompt 装配细节上存在有限漂移；判断 merge 风险时，应优先看 `/soulvai2/*` 与 `/api/v1/*` 主合同面是否稳定
5. 只有当 `/v1/messages` 的漂移影响到 Anthropic-compatible JSON/SSE 基本合同、本地 operator/debug 用法、或真实兼容调用方时，才应把它升级为 merge blocker

### 5.2 `POST /soulvai2/chat`

这是当前主产品非流式聊天入口。

```text
/soulvai2/chat
-> createPgChatRoutes()
-> x-service-key auth
-> resolveWorkspaceKey(character_id, user_id, workspace_key?)
-> bind effective domain policy
-> MessageInbox.submit()
-> current AlanBotEngine class
-> runtime bootstrap + PG hydrate to runtime workspace
-> Alan behavior kernel admission / pipeline
-> public-life bridge (only when kernel side effects are allowed)
-> delivery + persistence
-> JSON response
```

当前实现事实:

1. 这条路径今天由 `AlanBotEngine` 类承接
2. `workspace_key` 是 canonical runtime scope
3. 请求 contract 现已支持显式 `domain_profile`
4. 未显式提供 `domain_profile` 时，会先尝试读取 PG-backed workspace profile 中的明确 domain 元数据
5. 当前 canonical domain source 是 `alan_profile.preset.runtime_domain_profile`
6. `vibe_agent.metadata.domain_profile` 仅作为兼容 mirror，读取优先级低于 preset
7. 请求返回会显式带回 `effective_domain_profile`
8. `response_locale` 现已作为可选请求输入写入 event metadata
9. runtime static profile 当前优先读取 `alan_profile_locale(locale)`；没有 localized row 时退回 source locale，再退回 legacy `alan_profile`
10. localized WI 当前优先读取 `alan_wi_entry(locale)`；没有 localized row 时退回 `locale IS NULL`
11. `soulvai2.alan_profile_locale` 已通过 `migrations/004_soulvai2_alan_profile_locale.sql` 固化，并从 `alan_profile` 回填 source locale rows
12. runtime materialization 前如果发现 canonical/mirror 缺失，会在 reviewed 卡上自动补齐为 `companion_safe`
13. `kernel_entry` 已进入返回、trace 和 debug 面
14. 最近 reviewed 14 张活跃 `soulvai2` 角色卡已补齐显式 `companion_safe` 绑定，因此主链不再主要依赖空值 fallback
15. 执行 lease、advisory lock 与 runtime workspace path 已下沉到 `(workspace_key, user_id, request)` 粒度
16. 每次私聊运行都会先读取 `alan_collective_snapshot`，并在 turn 结束后追加 bounded collective event，不写入原始私聊文本
17. `public_life_side_effects_allowed` 当前由两层配置控制:
   - `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE`
   - `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE`
18. OpenAI-compatible S2 现在会按 model family 选择 token 参数；`gpt-5*` / `o*` 统一走 `max_completion_tokens`
19. Qwen-specific `enable_thinking` 只会发给需要它的 Qwen family，不再把该字段发送给 GPT-5/o-series
20. proactive runtime 已显式跟踪未回复预算字段：`last_user_reply_at`、`unanswered_proactive_count`、`last_proactive_sent_at`、`unanswered_window_start_at`
21. successful proactive send 现在会同时写入 PG chat history/session，而不是只停留在 proactive queue 表
22. 图片分享型 proactive reply 会被提升为结构化 `richPayload` / `rich_payload` metadata，供 API caller 直接消费
23. `soulvai2` / `clawti` 产品 caller 当前还必须透传 `metadata.session_id = app conversationId`；否则 PG chat history 会退回 workspace 维度 latest active session 猜测，存在跨会话污染风险
24. `soulvai2` 主产品当前默认只维护单条 active chat thread；Alan PG adapter 必须把“caller 已选定的 session”当成真相，而不是把“同 workspace 多 active conversation 并存”当作正常主路径

发布前 gate:

```bash
npm run verify:soulvai2:release-gate
npm run verify:soulvai2:private-state
npm run verify:soulvai2:dual-user-live-proof
```

`alan_collective_snapshot` 维护规则:

1. `verify:soulvai2:release-gate` 会把缺失 `alan_collective_snapshot` 视为 release blocker。
2. 以下情况后，必须重新跑 `npm run verify:soulvai2:release-gate`：
   - 批量导入或批量修订角色卡，导致最近活跃 14 张卡样本变化
   - 新建、回填、迁移或修复 `alan_profile` / `alan_profile_locale`
   - 清库、迁移、回档、修复或重建 `alan_collective_snapshot`
   - 怀疑 collective snapshot 被误删、漏写、未初始化的任何操作之后
3. 如果 gate 报 `collective snapshot missing`，先执行：

```bash
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --dry-run --latest=14
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --latest=14
npm run verify:soulvai2:release-gate
```

4. 回填脚本只补最小 bounded snapshot；它不能写入私聊 raw payload，gate 仍会继续检查 raw payload leakage。

双用户隔离 proof:

1. 选择同一个 `character_id`
2. 用两个不同 `user_id` 发真实 `/soulvai2/chat`
3. 验证 chat/history/fault/emotion/behavior/goals/proactive/memory 都不串
4. 删除本地 runtime workspace 并重启，再次从 PG 读回同样结果

当前架构债:

1. 文档目标是“domain policy first”
2. `/soulvai2/*` 已把 effective domain 暴露给调用方，但未 review 的旧卡仍可能缺少显式 `domain_profile/runtime_domain_profile` 字段
3. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 仍把 PG-scope domain 处理写死为 `companion_safe`
4. 这仍是 transitional debt，不是最终架构

### 5.3 `POST /soulvai2/chat/stream`

链路与非流式一致，差异只在输出:

- caller metadata 必须保留 `session_id`
- stream route 必须把 `response_locale` 与 caller metadata 合并后再提交给 `MessageInbox`
- 不能只保留 locale 而丢失 `session_id` / `user_name`

```text
/soulvai2/chat/stream
-> createPgChatRoutes()
-> MessageInbox.submit(hooks)
-> current AlanBotEngine class
-> Alan behavior kernel
-> onSystem2Chunk
-> Anthropic-style SSE
```

### 5.4 `/clawti/*`

这是兼容前缀，不是独立产品架构。

```text
/clawti/*
-> same adapter chain as /soulvai2/*
-> deprecated compatibility header
```

### 5.5 `/soulvai/*`

这是旧产品兼容路径，不是当前主路径。

```text
/soulvai/chat
-> soulvaiRoutes()
-> x-service-key auth
-> validate workspace_key
-> bind effective domain policy
-> MessageInbox.submit()
-> current SoulvaiEngine class
-> runtime workspace hydrate + pipeline
-> JSON or Anthropic SSE
```

当前状态:

1. 它是 legacy adapter path
2. 它不是当前主要验收面
3. 它当前不是完整的 runtime-state / planner-contract parity path
4. 它也应最终服从相同的 domain-policy / trace / control-plane contract

## 6. `/api/v1/*` 如何接入内核

`/api/v1/*` 不是“旧 internal 路由原封不动搬出”，而是聚合层。

```text
/api/v1/*
-> serviceKeyAuth
-> apiV1Routes()
-> resolveClawtiScope()
-> if PG scope:
     route-specific domain handling
     -> current AlanBotEngine helper / PG-backed path
   else:
     AlanEngine-backed fallback/admin/debug path
-> envelope JSON
```

### 6.1 PG scope 命中条件

以下任一条件满足即可尝试命中当前 PG 产品适配器:

1. `workspace_key`
2. `product=soulvai2|clawti` + `character_id + user_id`

### 6.2 当前已接上 PG scope 的能力

- chat / sessions / history
- public-profile / plaza
- goals
- proactive / proactive check / proactive rich payload
- testing reply-mode
- structured memory / commitments / persist-stats
- debug simulate / traces / faults / control-plane / export
- metrics

### 6.3 Proactive Path Convergence

- PG proactive path 现在把 successful send 同步写入 `vibe_conversation` / `vibe_message`，因此 restart 后 chat/history 与 proactive queue 可以对齐回放
- `applyUnansweredBudgetSuppression()` 当前会在 regular budget 用尽后要求 backoff；`bootstrap_mode='guest_light'` 是唯一显式 bypass
- 如果 proactive reply 带 Markdown 图片，engine 会提取图片并下发结构化 share payload，而不是要求 caller 自己重新解析正文
### 6.4 PG-scope domain parity 现状

- `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 现已支持显式 `domain_profile` 传入，`companion_safe` 仅作为 fallback
- PG-scope chat / simulate / proactive 已经会透传 `response_locale` 到 PG engine，并触发 locale-aware static materialization
- `/api/v1/debug/control-plane/runtime` 与 `/api/v1/debug/behavior/public-life/simulate` 已支持显式 `domain_profile`
- `/soulvai2/*` PG-scope 路由已具备完整的 workspace-level domain resolution（含 PG metadata 绑定和缓存）
- 仍有部分 admin helper 路径使用 `companion_safe` 默认值
- `soulvai2` product-shell 下一阶段 TODO：
  - 统一 `chat / proactive / picture-share` 的 `artifacts[]` envelope
  - 为 preview-producing artifacts 提供后台 audit/debug 查询入口
  - 为角色 recap 增加 recap log + replay API

### 6.5 当前仍保留 Alan fallback 的能力

- cards / presets / worldbooks（包括 `POST /api/v1/cards/generate` 与 `POST /api/v1/cards/create` 的完整角色卡生成能力；前者产出自然语言 draft，后者产出结构化 create/import draft，对外都支持 `output: 'full'` 返回 `AlanCardV1` runtime package，详见 `docs/CARD-GENERATION-GUIDE.md`）
- 部分 admin helper
- `custom-emotions`
- `memory extraction`
- 未带 PG scope 的 `/api/v1/*` 请求

## 7. 存储与执行边界

### 7.1 行为真相与持久化真源

要区分两个层次:

1. `runtime_state` 是行为内核的 canonical truth slice
2. PG 是主产品路径的持久化真源

当前 PG 持久化覆盖:

- chat history / sessions
- emotion / WI / structured memory
- runtime_state
- public_life
- goal config + user-scoped goal runtime
- proactive policy + user-scoped runtime/messages
- collective snapshot / event log
- traces / metrics / faults
- config overrides（仅限非模型 runtime 参数；当前若持久化到 PG，只允许 `soulvai2.alan_config_overrides`）
- S1/S2 模型选择当前只认 `.env.local` / `.env.server` + restart；`internal/models.json` 仍可作为历史缓存文件存在，但启动与 hydration 不再用它恢复 active model

### 7.2 workspace 是执行缓存

当前 pipeline / compiler / debug 仍然依赖 workspace 文件:

- `SOUL.md`
- `IDENTITY.md`
- `IMPULSE.md`
- `internal/card-data.json`
- `internal/models.json`
- `config.json`

正确链路是:

```text
control-plane/bootstrap resolution
-> PG hydrate
-> runtime workspace materialize (scoped by workspace, user, request)
-> kernel / pipeline execution
-> flush back to PG
```

不是“已经纯 PG”。

## 8. Trace / Control-Plane Contract

按 spec，Alan behavior engine 必须是 glass-box runtime。

因此文档口径必须固定为:

1. meaningful run 必须可生成结构化 trace
2. trace 必须记录 rule/policy path、fallback、rollback、state delta
3. runtime debug 与 public-profile debug 应共享 control-plane/bootstrap truth
4. synthetic/debug path 不得污染真实生产分析面

当前已接上的实现面:

- `kernel_entry`
- traces / metrics / faults
- control-plane runtime / public-profile / compare
- debug export

目标上的最低 trace 层级应包括:

- `t0_state`
- `t1_time_sync`
- `t2_event_context`
- `t3_s1_output`
- `t4_planner_output`
- `t5_tool_orchestration`
- `t6_s2_execution`
- `t7_delivery`
- `t8_final_state`

control-plane 上的共享 bootstrap truth 应收敛到:

```text
PackageSourceRequest
-> ResolvedPackageSource
-> PolicyResolutionOutput
-> ActivationInputSource
-> RuntimeBootstrapSource
```

仍需继续收敛的点见开发计划。

## 9. 当前架构债

以下是当前实现仍未完全满足 spec 的点:

1. `domain_profile` 已成为 `soulvai2` 主路径的显式输入，但还没有在所有产品路径上收敛
2. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 今天仍以 `companion_safe` 作为实现默认值
3. `AlanEngine` 仍承载部分 fallback/admin/debug 路由
4. control-plane/bootstrap 虽然已存在正式对象，但并非每条产品路径都完全共享同一套绑定语义
5. 未 review 的旧卡仍可能缺少 canonical domain 字段，因此 repair/fallback 逻辑仍存在
6. 文档之外的部分代码注释与类名仍会让人误解为“多个平级引擎”

## 10. 文档关系

这份文档回答“怎么接”。

其余主文档职责:

- `docs/ARCHITECTURE.md`: 定义分层与边界
- `docs/DEVELOPMENT-PLAN.md`: 定义剩余收敛计划
- `docs/API-REFERENCE.md`: 定义 HTTP contract 与逐路由调用链

# Soulvai2 Private State Storage Redesign

更新时间: 2026-03-11

> 约束文档:
> - `docs/debug/specs/alan-behavior-engine-dev-spec.md`
> - `docs/ARCHITECTURE.md`
> - `docs/INTEGRATION-GUIDE.md`
> - `docs/DEVELOPMENT-PLAN.md`

## 0. 实施状态

### 2026-03-11 Phase 0

已新增 migration 草案:

1. `migrations/002_soulvai2_private_state_refactor.sql`
2. `migrations/003_soulvai2_private_state_schema_fix.sql`

当前状态:

1. 先以 migration 固化 private / collective 目标表
2. 不在这一步做 destructive drop
3. 后续任务再逐项切 fault / memory / goals / proactive / collective 读写
4. `003` 是对 `002` 早期误落到 `clawti.*` 的纠偏，direct PG client 统一以 `soulvai2.*` 为准

### 2026-03-11 Final Cutover

当前 `soulvai2` 主链已完成:

1. `fault state`、structured memory、goals、proactive runtime/messages 全部切到显式 `(workspace_key, user_id)` 表
2. collective state 已独立成 `alan_collective_event_log` / `alan_collective_snapshot`，并要求不落私聊 raw payload
3. 执行隔离粒度已从 `workspace` 下沉到 `(workspace, user)`，runtime workspace path 细化到 `(workspace/user/request)`
4. 已补齐 `backfill:soulvai2:private-state` 与 `verify:soulvai2:private-state`
5. `verify:soulvai2:release-gate` 现在同时校验 reviewed 卡的 runtime materialization、private-state cutover 和 collective snapshot hygiene
6. direct PG migration / backfill / verification queries 已明确落到 `soulvai2.*`，不再依赖 `clawti.*` 直连

## 1. 背景

`soulvai2` 主链已经跑通:

```text
PG profile/card data
-> runtime workspace materialization
-> Alan behavior kernel / pipeline
-> chat persistence / traces / metrics / runtime state
```

但当前存储结构仍是“过渡态”，主要问题不是“能不能跑”，而是:

1. private state 和 shared state 还没有完全拆干净
2. 部分 user scope 仍通过 synthetic scope key 实现，而不是数据库显式建模
3. 同一个 agent 的热点并发仍以 `workspace` 为串行粒度
4. 未来如果量上来，再改 private/shared/collective 边界，回填成本会高很多

本设计只讨论 `soulvai2` 主链，不覆盖:

1. `/api/v1`
2. 旧 `/soulvai/*`
3. Alan fallback 全量清理

## 2. 当前问题总结

### 2.1 已经相对正确的部分

以下设计可保留:

1. `vibe_conversation` / `vibe_message` 按 `agent_id + user_id` 定位私聊会话
2. `alan_behavior_state` 已经是 `(workspace_key, user_id)` 主键
3. `public_life_*` 已经显式带 `workspace_key + character_id + user_id`
4. 角色卡、`SOUL.md`、`IDENTITY.md`、`preset.json` 的 PG -> workspace 物化链路已稳定

### 2.2 当前不够理想的部分

#### A. private state 仍有 synthetic scope key

目前部分 store 通过:

```text
workspace_key::user:<user_id>
```

来模拟 user scope。

这已经比共享裸 `workspace_key` 安全，但它是兼容策略，不是长期最佳模型。

#### B. structured memory 仍未显式 user-scoped

目前结构化记忆相关表仍主要以 `workspace_key` 为主索引语义。用户隔离依赖 synthetic scope key，而不是数据库显式列。

这会影响:

1. 查询与索引优化
2. 迁移可读性
3. 调试与审计
4. 并发控制建模

#### C. fault state 仍不是正式 user-scoped 表

fault state 当前仍是 workspace 级主键语义，user 隔离只是通过 synthetic key 兼容。

#### D. goals / proactive 仍偏 workspace blob 语义

`goal_state` 目前仍是 workspace blob 中的 `users` map。对现阶段可用，但不利于后续按 user 做并发、审计和增量迁移。

#### E. 并发粒度仍是 workspace 级

当前同一个 agent 的请求在执行时仍按 `workspace_key` 串行。

这意味着:

1. 私聊串台风险已经大幅下降
2. 但热点 agent 的不同用户请求仍会排队
3. 对“同一 agent 高并发”不够友好

## 3. 目标

本次重构目标不是追求“绝对终局”，而是把 `soulvai2` 主链收敛到一个可长期演进的结构。

目标分三层:

### 3.1 Shared Static State

共享、可缓存、非私聊态:

1. `vibe_agent`
2. `alan_profile`
3. 角色卡
4. `SOUL`
5. `IDENTITY`
6. `preset`
7. `WI`

### 3.2 Private User State

严格 `(workspace_key, user_id)` 隔离:

1. chat session/history
2. emotion
3. runtime state
4. structured memory
5. fault state
6. user goals state
7. proactive runtime/messages

### 3.3 Collective Companion State

显式共享、去私密化、可聚合:

1. shared milestones
2. collective lore facts
3. public presence summary
4. shared attachment heat
5. recent public activity summary

这层不能复用 private emotion/private memory/private chat raw data。

## 4. 方案比较

### 方案 A: 继续沿用 synthetic scope key

做法:

1. 保持当前 `workspace_key::user:<id>` 模式
2. 继续补缓存、索引和锁

优点:

1. 改动最小
2. 短期见效快

缺点:

1. 表结构继续模糊
2. 长期迁移更难
3. 并发与审计都不够干净

结论:

不推荐作为长期方案。

### 方案 B: 渐进重构

做法:

1. 新建显式 user-scoped 表
2. 保留旧表过渡
3. 双写、回填、切读、清理
4. 共享陪伴感单独建 collective state

优点:

1. 风险最可控
2. 可逐步切流量
3. 适合当前已有线上数据

缺点:

1. 会有一段双写成本
2. 迁移期逻辑更复杂

结论:

推荐。

### 方案 C: 直接 event-sourcing 重写

做法:

1. 所有状态统一事件化
2. reducer 产出 user snapshot 和 collective snapshot

优点:

1. 终局更干净

缺点:

1. 周期长
2. 风险高
3. 当前不值得

结论:

不推荐当前阶段采用。

## 5. 推荐方案

推荐使用 **方案 B: 渐进重构**。

原则:

1. private state 全部显式 user-scoped
2. collective companion state 单独建模
3. 执行并发粒度从 `workspace` 下沉到 `(workspace, user)`
4. 迁移采用双写与回填，不做大爆炸切换

## 6. 目标表结构

### 6.1 保留的 shared/static 表

保留:

1. `vibe_agent`
2. `alan_profile`
3. `vibe_conversation`
4. `vibe_message`
5. `public_life_*`
6. `alan_goal_config`
7. `alan_proactive_policy`

### 6.2 新的 private user state 表

新增或切换目标:

1. `alan_private_emotion(workspace_key, user_id, snapshot, version, updated_at)`
2. `alan_private_runtime_state(workspace_key, user_id, state, schema_version, updated_at)`
3. `alan_private_memory_log(id, workspace_key, user_id, content, created_at)`
4. `alan_private_memory_facts(workspace_key, user_id, id, key, value, confidence, source, updated_at, expires_at, row_updated_at)`
5. `alan_private_memory_episodes(workspace_key, user_id, id, summary, salience, tags, created_at, last_recalled_at, source, row_updated_at)`
6. `alan_private_memory_affective_traces(workspace_key, user_id, id, emotion, valence, intensity, summary, created_at, source, row_updated_at)`
7. `alan_private_memory_commitments(workspace_key, user_id, id, content, due_at, status, created_at, completed_at, source, last_reminded_at, row_updated_at)`
8. `alan_private_fault_state(workspace_key, user_id, state, updated_at)`
9. `alan_goal_user_state(workspace_key, user_id, state, updated_at)`
10. `alan_proactive_user_runtime(workspace_key, user_id, state, updated_at)`
11. `alan_proactive_user_messages(id, workspace_key, user_id, character_id, content, created_at, is_read, is_muted, trigger_reason, trigger_type, trigger_confidence, trigger_rank, trigger_metadata, goal_context, updated_at)`

### 6.3 新的 collective companion state 表

V1 先做两张:

1. `alan_collective_event_log`
2. `alan_collective_snapshot`

建议字段:

#### `alan_collective_event_log`

1. `id`
2. `workspace_key`
3. `actor_user_id`
4. `event_type`
5. `visibility`
6. `payload`
7. `created_at`

#### `alan_collective_snapshot`

1. `workspace_key`
2. `snapshot`
3. `version`
4. `updated_at`

## 7. 数据迁移策略

### 7.1 总原则

1. 不做全量停机重写
2. 先加新表
3. 主链双写
4. 旧数据做可解释回填
5. 无法安全归属到某个 user 的旧共享数据，不做 fan-out 复制

### 7.2 emotion 迁移

现状:

1. 旧 `alan_emotion(workspace_key)`
2. 新 `alan_private_emotion(workspace_key, user_id)`

迁移策略:

1. 新用户若无 private emotion，可用默认空状态初始化
2. 旧共享 emotion 只保留为 legacy seed / fallback 观察数据
3. 不把旧共享 emotion 强行复制给所有用户

原因:

无法证明旧共享 emotion 属于哪个用户。

### 7.3 structured memory 迁移

现状:

1. append-only `alan_memory`
2. structured `alan_memory_*`
3. 部分 user scope 通过 synthetic scope key 表示

迁移策略:

1. 新建显式 `alan_private_memory_*`
2. 扫描旧表:
   - 若 `workspace_key` 可解析出 synthetic user scope，则拆成 `(workspace_key, user_id)`
   - 若无法解析 user，则视为 legacy shared memory
3. legacy shared memory 不做 fan-out
4. legacy shared memory 有两个去向:
   - 只归档
   - 或被整理为 collective seed

### 7.4 fault state 迁移

现状:

1. `alan_fault_injection_state(workspace_key)`
2. user 隔离只是 synthetic scope key

迁移策略:

1. 新建 `alan_private_fault_state(workspace_key, user_id, state, updated_at)`
2. 主聊天链改为只读写 private 表
3. 旧 workspace 级 fault 仅保留给 legacy/local/admin 调试

### 7.5 goals 迁移

现状:

1. `alan_goal_config(workspace_key)` 可保留
2. `alan_goal_state(workspace_key, state)` 内部是 `users` map

迁移策略:

1. 保留 `alan_goal_config`
2. 新建 `alan_goal_user_state`
3. 从 `users` map 爆开为多行
4. 迁移完成后，主链只读写 user row

### 7.6 proactive 迁移

建议:

1. `policy` 继续 workspace 级
2. `runtime/messages` 改 user 级
3. 本轮与 emotion/memory/fault/goals 一起重构

## 8. 读写切换策略

### Phase 0: Schema

1. 新建所有 private/collective 表
2. 不切读写
3. 用 migration 管理，不再依赖请求路径建表

### Phase 1: Dual Write

1. `soulvai2` 主聊天链写新表
2. 保留旧表写入一段时间
3. 读仍以旧逻辑为主，或新优先但带 fallback

### Phase 2: Backfill

1. 迁 emotion
2. 迁 memory
3. 迁 fault
4. 迁 goals
5. 迁 proactive

### Phase 3: Read Cutover

主聊天链切到:

1. emotion -> private table only
2. memory -> private structured tables only
3. fault -> private table only
4. goals -> user row only
5. proactive runtime/messages -> user row only
6. collective state -> snapshot only

### Phase 4: Concurrency Cutover

1. queue key 改成 `(workspace_key, user_id)`
2. advisory lock key 改成 `(workspace_key, user_id)` 组合
3. temp runtime workspace path 改成 `(workspace, user, request)` 级

### Phase 5: Cleanup

1. 观察期至少 2-4 周
2. 删除 legacy private-state fallback
3. 旧共享表转 archive 或只保留 admin 使用

## 9. 并发模型建议

### 9.1 当前问题

当前热点并发的核心瓶颈不是单张表，而是执行粒度:

1. 同 agent 的请求仍按 `workspace_key` 串行
2. 不同用户虽然私聊态不再共享，但执行依旧排队

### 9.2 推荐目标

把并发拆成两类:

#### A. Private chat path

1. 执行单元 = `(workspace_key, user_id)`
2. 可并行
3. 不抢全局 workspace 锁

#### B. Collective companion path

1. 事件化写入 `alan_collective_event_log`
2. reducer 异步生成 `alan_collective_snapshot`
3. 聊天只读 snapshot，不内联强一致更新

这样可以同时满足:

1. 私聊态不串
2. 单 agent 多用户并发更可扩展
3. 共享陪伴感有独立模型

## 10. 风险

1. 双写期复杂度上升
2. synthetic scope key 解析错误会导致旧数据错迁
3. 如果 collective state 定义过宽，可能重新引入隐性串台
4. 如果 migration 不先完成，运行时动态建表会继续带来生产不确定性

## 11. 验收标准

### 11.1 数据层

1. private emotion/memory/fault/goals 全部显式 `(workspace_key, user_id)` 建模
2. 主聊天链不再依赖 synthetic scope key
3. collective state 与 private state 完全分离

### 11.2 产品层

1. 同一个 agent，不同用户聊天不串 emotion/memory/fault/runtime/goals
2. 同一个 agent 的不同用户请求不再被全局 workspace 串行
3. collective companion state 可被聊天安全读取，但不会泄露私聊原始数据

### 11.3 运维层

1. 所有新表通过 migration 创建
2. backfill 可重复执行
3. 读切换和清理有明确观察窗口

## 12. 需要你确认

### 必须确认 1

`collective companion state` V1 是否只做这两张表:

1. `alan_collective_event_log`
2. `alan_collective_snapshot`

我的建议: **是**。V1 不要直接引入更多共享人格态表。

### 必须确认 2

对旧共享 emotion / shared memory 数据，是否采用:

1. 不 fan-out 给所有用户
2. 仅作为 legacy seed / archive / collective seed

我的建议: **是**。不要伪造“每个用户都拥有这份旧共享私聊态”。

### 必须确认 3

`goals` 是否现在一起拆成 `alan_goal_user_state`，还是后置到 memory/fault 之后。

我的建议: **现在一起拆**。因为它已经天然是 per-user 语义。

### 必须确认 4

`proactive` 是否本轮一起重构为 user-scoped runtime/messages。

我的建议: **现在一起重构**。

### 必须确认 5

并发切换是否接受:

1. private path 按 `(workspace_key, user_id)` 执行
2. collective path 异步 reducer

我的建议: **接受**。这是支持热点 agent 的关键。

### 必须确认 6

V1 是否继续默认:

```text
所有 reviewed soulvai2 卡 = companion_safe
```

我的建议: **是**。先不要同时引入更多 domain 复杂度。

---
name: chat-test-code-read
description: Use when auditing whether a soulvai2 chat route really reaches AlanBotEngine and the Alan kernel, which PG/workspace data participate in one turn, and whether wrapper upgrades are truly smooth.
---

# Chat Test Code Read

## Goal

回答 4 个问题:

1. 路由有没有真的进入 `AlanBotEngine.run()`？
2. 哪些 PG 数据会被带进一次聊天？
3. 哪些 workspace 文件会被物化和读写？
4. 哪些 side surfaces 只是共享状态，不是聊天主链？

如果用户关心“同一个 agent 多用户会不会串台 / 能不能扛并发”，再补 3 个问题:

5. 哪些状态是按 `workspace + user` 隔离的？
6. 哪些状态仍然只按 `workspace` 共享？
7. 同一个 `workspace` 的并发是串行、乐观并行，还是依赖分布式锁？

## Always Read in This Order

1. route handler
2. `MessageInbox`
3. `AlanBotEngine.run()`
4. runtime bootstrap / pipeline
5. persistence / trace

## soulvai2 Main-Path Facts

一次正常 `/soulvai2/chat` 会参与:

- chat history
- `identity`
- `soul`
- `card_data`
- `preset`
- WI
- structured memory
- emotion
- runtime state
- goals
- proactive runtime/messages
- collective snapshot
- trace / metrics

其中:

- `IDENTITY.md`
- `SOUL.md`
- `internal/card-data.json`
- `internal/preset.json`

会先从 PG 物化到 runtime workspace。

私聊执行期间，runtime workspace 临时路径应细化到:

- `(workspace/user/request)`

当前 canonical 模块入口:

- `src/storage/pg/alan-bot-engine.ts`

当前 route-visible 审计字段:

- `effective_domain_profile`
- `public_life_bridge`
- `side_effects.public_life_bridge_allowed`
- `side_effects.public_life_bridge_executed`

## Mandatory Live Check

```bash
npm run verify:soulvai2:release-gate
```

现在默认会遍历最近 14 张活跃且 profile 完整的 `soulvai2` 角色卡，不再只抽 2 个样本。

此外还要确认:

- private user state 已不再落回 shared workspace rows
- collective snapshot 已存在
- collective snapshot 不含 raw chat payload

## Concurrency / Cross-Talk Checklist

按这个顺序核:

1. route inbox key
2. engine chat-history cache key
3. emotion store/cache key
4. structured memory store/cache key
5. runtime-state persistence key
6. goal/proactive persistence key
7. workspace lease / advisory lock

当前项目里要特别关注:

- `MessageInbox` 是否按 `workspace:user:character:domain` 分桶
- `chatHistoryCache` 是否按 `workspace:user` 分桶
- `emotion` / `structuredMemory` / `fault state` 对私聊主路径是否按 `workspace:user` 存
- `runtime_state` 是否是 `(workspace_key, user_id)` 主键
- `goal/proactive` 是否分别落在 `alan_goal_user_state` / `alan_proactive_user_runtime` / `alan_proactive_user_messages`
- collective snapshot 是否只按 `workspace_key` 共享，且不混入私聊 raw payload
- `WorkspaceSerialQueue` 是否按 `(workspace, user)` 串行，而不是把整个 `workspace` 串行化
- advisory lock 是否对同一 `(workspace, user)` 生效，并允许同 workspace 不同 user 并发
- runtime workspace path 是否按 `(workspace/user/request)` 隔离

结论口径要分开写:

- “聊天历史是否串用户”
- “情绪/记忆/故障注入是否共享”
- “同 agent 热点并发会不会排队”
- “单机串行和多实例分布式锁是否一致”

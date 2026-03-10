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
- trace / metrics

其中:

- `IDENTITY.md`
- `SOUL.md`
- `internal/card-data.json`
- `internal/preset.json`

会先从 PG 物化到 runtime workspace。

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

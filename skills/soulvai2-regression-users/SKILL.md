---
name: soulvai2-regression-users
description: Use when selecting live PG-backed soulvai2 users and agents for chat regression, especially when profile/card injection and domain binding must be verified before running chat.
---

# Soulvai2 Regression Users

## Rule

不要先假设固定账号是永真。
先查 PG，再选可用样本。

筛选条件:

1. `vibe_agent.status = 'active'`
2. `workspace_key is not null`
3. `alan_profile.identity/soul/card_data` 完整

## Preferred Shapes

- `classic + simple`: 基础聊天回归
- `enhanced + import`: profile/card 注入回归

## Current Verified Defaults

截至 2026-03-10:

- `classic + simple`
  - owner: `e2e-test@clawti.com`
  - sample agent: `efc156fb-1559-49f7-9145-a913e02a75f0`
- `enhanced + import`
  - owner: `jacobsonkuo74@gmail.com`
  - sample agent: `5d9fe4f2-65e9-42ce-b036-507ca53b1508`

## Mandatory Check

回归前至少执行:

```bash
npm run verify:soulvai2:release-gate
```

如果最近活跃卡缺 domain 绑定，先执行:

```bash
npm run repair:soulvai2:domain-profiles
```

## Domain Assumption

当前 reviewed 最新 14 张活跃卡统一按 `companion_safe` 维护。
如果回归发现 live 数据偏离这个前提，先修 profile bootstrap，再跑聊天。

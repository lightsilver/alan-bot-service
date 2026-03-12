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

## Local Operator Context

本地固定值只放在仓库外，不放 Git。

canonical 路径:

- `~/.codex/AGENTS.md`

section format:

````md
<!-- alan-bot-service:local-regression-context:start -->
```json
{
  "pg": {
    "url": "postgresql://<local-only>",
    "envNames": ["SOULVAI_PG_URL", "ALAN_PG_URL", "CLAWTI_PG_URL"],
    "serviceKey": "<local-only>"
  },
  "users": {
    "restartDrill": {
      "userId": "<live user id>",
      "characterId": "<live agent id>",
      "sessionIdPrefix": "drill-session"
    },
    "classicSimple": {
      "email": "e2e-test@clawti.com",
      "userId": "<live user id>",
      "agentId": "<live agent id>",
      "workspaceKey": "<live workspace key>"
    },
    "enhancedImport": {
      "email": "jacobsonkuo74@gmail.com",
      "userId": "<live user id>",
      "agentId": "<live agent id>",
      "workspaceKey": "<live workspace key>"
    }
  },
  "auth": {
    "dashboardCookieName": "alan_session",
    "dashboardForceResetCookieName": "alan_force_reset",
    "dashboardCookieValue": "<local-only optional>",
    "dashboardCookieRefreshCommand": "<local-only optional>"
  }
}
```
<!-- alan-bot-service:local-regression-context:end -->
````

repo 内脚本会优先读取这个 section；真实值不要复制进仓库。

## Current Verified Defaults

截至 2026-03-11:

- `classic + simple`
  - owner: `e2e-test@clawti.com`
  - owner_user_id: `82SbgrdrL30dIwUVfWQEuQoRIsn2hRY9`
  - sample agent: `efc156fb-1559-49f7-9145-a913e02a75f0`
  - workspace_key: `4a18d307-32cf-415f-91f9-dd8001e84a65`
- `enhanced + import`
  - owner: `jacobsonkuo74@gmail.com`
  - owner_user_id: `ApWnVvp6YRdwTQJNCzSBHHMZv4bsJ0v0`
  - sample agent: `5d9fe4f2-65e9-42ce-b036-507ca53b1508`
  - workspace_key: `30625660-cf65-47fa-96c8-c1bd3a67eeb0`

## Cookie Note

dashboard 受保护页面当前认 `alan_session` / `alan_force_reset`。

- cookie 名称是稳定的
- cookie 值不是稳定常量，必须只保存在本地 operator context 里
- 如果本地没有有效 cookie，脚本应报缺失，不要臆造一个值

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

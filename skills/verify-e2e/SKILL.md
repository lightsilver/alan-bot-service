---
name: verify-e2e
description: Use when verifying the full soulvai2 chat path from HTTP request through AlanBotEngine, workspace materialization, kernel execution, and PG persistence.
---

# Verify E2E

## Full Path

```text
client
-> /soulvai2/chat
-> route auth + scope
-> MessageInbox
-> AlanBotEngine.run()
-> workspace materialization
-> Alan behavior kernel
-> PG persistence + trace
```

## Required Checks

1. `GET /soulvai2/health`
2. `npm run drill:soulvai2:profile-injection`
3. one real `POST /soulvai2/chat`

## Acceptance

E2E 通过不只是 `200 OK`。
还要证明:

1. PG profile/card 数据确实被注入
2. runtime workspace 文件真实生成
3. effective domain 正确
4. trace / persistence 正常写回

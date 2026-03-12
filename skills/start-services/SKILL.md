---
name: start-services
description: Use when starting the local alan-bot-service stack for soulvai2 chat verification, profile injection drills, or runtime regression.
---

# Start Services

## Minimal Local Stack

当前项目最常见的本地启动目标是:

1. `alan-bot-service` 单 app
2. embedding / LLM dependency
3. PG-backed `soulvai2` runtime

## Preferred Command

```bash
pnpm dev:local
```

它会先加载 `.env.local`，再启动当前服务入口。

## Health Checks

```bash
curl -s http://localhost:7088/health
curl -s http://localhost:7088/soulvai2/health
```

## Notes

1. 当前没有第二个 `7089/internalApp`。
2. `soulvai2` 主链依赖 PG + workspace materialization，不是纯文件态。

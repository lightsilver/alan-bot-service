---
name: soulvai2-card-profile-bootstrap
description: Use when creating, importing, repairing, or validating soulvai2 cards that must hydrate correctly from PG into runtime workspace files before chat.
---

# Soulvai2 Card Profile Bootstrap

## Required Runtime Inputs

一张可用的 `soulvai2` 卡至少要有:

1. `vibe_agent.status = 'active'`
2. `workspace_key`
3. `alan_profile.identity`
4. `alan_profile.soul`
5. `alan_profile.card_data`

推荐同时具备:

6. `alan_profile.preset`
7. `metadata.domain_profile`
8. `preset.runtime_domain_profile`

## Runtime Materialization Contract

聊天前必须能物化出:

- `IDENTITY.md`
- `SOUL.md`
- `internal/card-data.json`
- `internal/preset.json` if preset exists

## Domain Write Rule

修复/初始化 domain 时双写:

1. `vibe_agent.metadata.domain_profile`
2. `alan_profile.preset.runtime_domain_profile`

## Commands

批量修复最近 14 张 reviewed 活跃卡:

```bash
npm run repair:soulvai2:domain-profiles
```

全量 runtime 物化巡检:

```bash
npm run drill:soulvai2:profile-injection
```

## Current Reviewed Batch

截至 2026-03-10，最近 reviewed 14 张活跃卡统一是 `companion_safe`。

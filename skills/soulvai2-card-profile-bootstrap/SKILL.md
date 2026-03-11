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

## Canonical Domain Rule

唯一 canonical source:

1. `alan_profile.preset.runtime_domain_profile`

兼容 mirror:

2. `vibe_agent.metadata.domain_profile`

初始化/修复时:

1. 先写 canonical source
2. 再镜像到 agent metadata
3. 读取时以 canonical source 优先，metadata 只作为兼容兜底

## Commands

批量修复最近 14 张 reviewed 活跃卡:

```bash
npm run repair:soulvai2:domain-profiles
```

全量 runtime 物化巡检:

```bash
npm run drill:soulvai2:profile-injection
```

private-state cutover 验证:

```bash
npm run verify:soulvai2:private-state
```

发布前 gate:

```bash
npm run verify:soulvai2:release-gate
```

## Release Gate Expectations

当前 release gate 除了检查 `IDENTITY.md` / `SOUL.md` / `card-data.json` / `preset.json` 物化外，还要求:

1. private state 已切到显式 user-scoped rows
2. 同一个 `workspace` 不再残留 shared private-state rows
3. collective snapshot 已存在
4. collective snapshot 不包含 raw chat payload

## Current Reviewed Batch

截至 2026-03-10，最近 reviewed 14 张活跃卡统一是 `companion_safe`。

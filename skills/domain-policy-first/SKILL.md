---
name: domain-policy-first
description: Use when changing soulvai2 chat inputs, runtime bootstrap, or policy routing that determines the effective domain profile before planner and S2 execution.
---

# Domain Policy First

## Rule

`domain_profile` 是 first-class input。

必须在以下步骤之前确定:

1. trigger policy
2. planner
3. S2 routing
4. hard-boundary enforcement

不得从用户文本推断。

## soulvai2 Current Source Order

1. request `domain_profile`
2. `vibe_agent.metadata.domain_profile`
3. `alan_profile.preset.runtime_domain_profile`
4. fallback `companion_safe`

截至 2026-03-10，最新 reviewed 14 张活跃 `soulvai2` 角色卡已初始化为 `companion_safe`，所以主链不再依赖大面积空值 fallback。

## Required Checks

1. `MessageInbox` key 是否包含 domain？
2. runtime bootstrap 是否拿到了同一个 effective domain？
3. trace / debug 是否能看到同一个 domain？

## Commands

```bash
npm run repair:soulvai2:domain-profiles
npm run drill:soulvai2:profile-injection
```

---
name: alan-trace-contract
description: Use when changing chat execution, limited entry, or public-life side effects that must remain visible in traces and observability output.
---

# Alan Trace Contract

## Rule

meaningful run 必须能被 trace 看到。

最低要求:

1. `kernel_entry`
2. effective domain
3. delivery result
4. fallback / enforcement
5. side-effect outcome

## Current soulvai2 Focus

普通聊天链如果触发了 `public-life bridge`，结果必须进入:

- action result
- persisted trace
- observability export

## Public-Life Side-Effect Logic

当前由两层控制:

1. `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE`
   - `off` -> no entry
   - `canary` -> limited
   - `primary` -> full
2. `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE`
   - `inherit`
   - `off`
   - `on`

默认逻辑:

- `canary + inherit` -> `public_life_side_effects_allowed = false`
- `primary + inherit` -> `public_life_side_effects_allowed = true`
- `canary + on` -> true
- `primary + off` -> false

只有当 `kernel_entry.capabilities.public_life_side_effects_allowed === true` 时，聊天主链才会执行 bridge。

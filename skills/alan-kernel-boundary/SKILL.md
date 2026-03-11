---
name: alan-kernel-boundary
description: Use when documenting, reviewing, or refactoring code paths that may confuse the Alan behavior kernel with product adapters such as soulvai2 or legacy hosts.
---

# Alan Kernel Boundary

## Rule

架构主语只有一个:

- `Alan behavior kernel`

产品层只能是:

- `soulvai2`
- `clawti` compatibility path
- `soulvai` legacy path

实现类名可以存在多个，但不能被写成多个平级架构引擎。

## Current Canonical Names

- `AlanEngine`: Alan/local host class
- `AlanBotEngine`: 当前 `soulvai2` PG 产品适配器类
- `ClawtiEngine`: `AlanBotEngine` 的 legacy export name
- `SoulvaiEngine`: 旧 `soulvai` 兼容适配器类

当前 canonical 模块入口:

- `src/storage/pg/alan-bot-engine.ts`

## Review Checklist

1. 代码或文档是否把 `AlanBotEngine` 写成“另一个平级内核”？
2. 产品路径是否被写成“引擎”而不是 adapter/shell？
3. `public-life`、`public-profile`、`character-compilation` 是否被误写成 kernel 本体？

如果答案是“是”，就需要收口。

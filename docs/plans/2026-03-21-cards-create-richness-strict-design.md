# Cards Create Richness Strict Design

> **Status:** approved direction, not fully implemented yet
> **Scope:** `alan-bot-service` card generation and structured create quality hardening

## Goal

让 `POST /api/v1/cards/create` 从“结构化字段导入后导出 final card”升级成“结构化输入下的完整 Alan canonical generation”，并且在 writer 失败或内容不达标时直接失败，不返回缩水卡。

## Current Reality

当前已经完成：

- `generateAlanCard().card` 已经收口为 final canonical card
- `/api/v1/cards/generate output=full` 与 `/api/v1/cards/create output=full` 都会返回 final canonical card
- final card 已包含 canonical behavior contract

当前仍存在：

- `cards/create` 的内容丰富度仍弱于 free-text `cards/generate`
- `generateWorldInfo()`、`writeGreetings()`、`writeSoul()` 仍按 non-fatal 设计
- provider content filter 可能让 `soul_md` 或其他 writer 产物变弱

## Design Decision

### 1. Keep Alan as the only runtime semantic authority

不把缺失 richness 的补偿逻辑回推给 `soulvai2`。`soulvai2` 只消费 final canonical card，不负责重新补 runtime 语义。

### 1.1 Embedding is part of canonical runtime quality

WI embedding 不是“可有可无的大 JSON”，而是 runtime semantic recall 的一部分。

因此这轮 strict create 还必须保证：

- writer 产出的 WI 最终能拿到 embedding
- `cards/create(full)` 可以按需把 embedding 返回给产品壳
- `soulvai2` 能把 embedding 落到 `alan_wi_entry.embedding`
- 聊天运行时能从 PG 读出 embedding 并参与 semantic scorer

### 2. Structured create must use the same generation grade as free-text generate

`cards/create` 必须继续基于结构化字段拼出高信息密度 source material，再走完整 writer pipeline，而不是只做导入式映射。

### 3. No degraded success

不接受以下结果仍然返回 `200 ok`：

- 缺 `soul_md`
- 缺 `impulse_md`
- 缺 greetings
- 缺 canonical behavior contract
- `wi_entries` 明显低于基线

### 4. Retry is allowed, downgrade is not

writer 命中 provider content filter 时，允许：

- 重试
- 改写输入表达方式
- 改写同义但更安全的 prompt 包装

不允许：

- 直接返回空 `soul_md`
- 直接跳过 writer 仍当成功
- 直接把 WI embedding 全部置空后仍当作“与离线精品卡等价”

## Pipeline Target

目标 pipeline：

```text
structured fields
  -> normalize fields
  -> build rich source material
  -> extract/merge effective fields
  -> generateWorldInfo (required in strict create mode)
  -> writeGreetings (required in strict create mode)
  -> writeSoul (required in strict create mode)
  -> assemble raw card
  -> import workspace
  -> export final canonical card
  -> strict quality gate
  -> success
```

## Strict Create Rules

### Required writers in strict create mode

- field normalization: required
- WI generation: required
- greeting writer: required
- soul writer: required
- WI embedding backfill: required for embedding-enabled create submissions

### Allowed failure handling

每个 required writer 的处理顺序：

1. primary attempt
2. retry with safer structured source material
3. retry with minimal prompt hardening
4. fail request

### Forbidden handling

- silent null
- partial success with missing sections
- saving a weak workspace and pretending the card is complete
- embedding-enabled create 请求下把 embedding 全部清空后继续返回成功

## Quality Gate

`cards/create` 返回成功前，至少验证：

- `identity_md` 非空
- `soul_md` 非空
- `impulse_md` 非空
- `greetings.length >= floor`
- `wi_entries.length >= floor`
- `embedded_wi_entries.length >= floor`
- 4 条 canonical `behavior:*` WI 全部存在
- `card_data.post_history_instructions` 存在
- `card_data.behavior_profile` 存在

更高阶 gate：

- 关键 markdown 长度不低于离线基线
- non-behavior WI 数量不低于离线基线

## Prompt Policy

这里不重新发明新 prompt。

策略是：

- 以主工程当前 prompt builder 为准
- 保持原任务目标和信息密度
- content-filter retry 时只做最小必要安全化包装
- 不把输出目标降格成“简单版 SOUL”

## Acceptance

最终验收不是看中间 workspace，而是看：

- `cards/create(full)` 返回的 final card
- 用这张 final card 落到 `soulvai2` 数据库后导出的 package
- 与离线高质量 baseline 的 richness 对比

如果比 baseline 少，就还不能算 create quality 对齐完成

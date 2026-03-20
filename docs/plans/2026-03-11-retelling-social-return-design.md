# Retelling Social Return Design

## Goal

在不新增 `act_type`、不改 planner 路由的前提下，为 limited `retelling_update` 增加 `social_echo_return + medium + user-return window` 的中间层关系信号，使其比默认 retelling 更能接住用户回流，但不越级到 `bright_return`。

## Constraints

- 不偏离 `docs/debug/specs/alan-behavior-engine-dev-spec.md` 的 limited / explainable / state-aware 方向
- 不把 pre-state 扩进 planner contract
- 不引入第二套 planner / fallback / risk gate
- 不把内部 explainability 当成公开稳定 API 承诺

## Problem

当前 retelling 已经有两端：

- stronger/high return -> `bright_return`
- ambient/low + user-return -> `retelling_user_return`

但 `social_echo_return + medium` 仍然落在默认 retelling 桶里，语义过粗。它和纯默认 retelling 不一样，因为：

1. hook 本身比 ambient 更有社交回声
2. 用户又是自己回来接这个分享

这类场景值得一个中间层 explainability，但不应该直接抬成 primary/high 的 bright 档位。

## Chosen Approach

继续把逻辑放在 limited-entry / entry-guard / limited-reply：

- limited-entry 识别 `social_retelling_return_buffer`
- entry-guard 生成新的 `reason_family` 和 summary
- limited-reply 给这个 tone 一条更个人化但仍克制的 fallback

planner 不扩 contract，只消费现有 retelling plan，再由 limited-entry 做最小 post-plan 调整。

## Detection Rule

定义 `social_retelling_return_buffer`：

- `pending retelling hook` 存在
- `source_type === social_echo_return`
- `retelling_pressure === medium`
- 当前 trigger 为 `user_message`
- 已满足 `user_initiated_retelling_return_window`
- relationship 足够稳：
  - `familiarity_score >= 72`
  - `safety_score >= 72`
  - `attachment_score >= 70`
  - `interaction_momentum >= 20`

## Behavioral Effect

- 仍然保持 `retelling_update`
- 不升级到 `bright_return`
- emotional tone 提升到一个新的中间层 tone
- fallback 文案比默认 retelling 更个人一点，但不变成高压或强烈亲密

## Explainability Additions

新增：

- `social_retelling_return_buffer: boolean`
- `limited_reason_family = retelling_social_return`
- 对应 summary

可选 taxonomy 扩展：

- `warmth_buffer_kind = retelling_social`
- `buffer_origin = retelling_social_user_return`

## Non-Goals

- 不把 `social_echo_return + medium` 直接升级到 `bright_return`
- 不改变 `ACT_TYPE_RULES`
- 不改变 public-life hook lifecycle

# Repair User Return Design

## Goal

在不改变 `repair_acknowledgement` 路由和现有 repair tone 桶的前提下，让 limited path 能识别“用户自己回来修复”这一关系信号，并把它体现在 repair explainability 上。

## Why This Slice

当前 repair explainability 已经能区分：

- fragile repair recovery
- settled recovery
- warm repair
- residual hurt
- cooldown
- cooling

但它还不能区分两种不同的 repair return：

1. 系统明确处于 `awaiting_reply_from = user`，用户回到一个 still-open repair window
2. 当前没有显式等待窗口，但上一次是角色先说完，之后用户自己回来修复

第二种情况本身是一个关系信号，值得被 audit surface 单独记录。

## Constraints

- 不新增 `act_type`
- 不改 planner rule ordering
- 不新增第二生成器
- 不扩大 public API 稳定承诺
- 尽量不新增新的 reply tone，保持低风险

## Chosen Approach

继续把逻辑限定在 limited-entry / entry-guard：

- limited-entry 识别 `user_initiated_repair_return_window`
- entry-guard 投影新的 reason family 和 summary
- reply tone 仍然复用现有 `warm_reflective`

## Detection Rule

定义 `user_initiated_repair_return_window`：

- 当前 `rule_id === repair_signal_or_marked_hurt`
- trigger 为 `user_message`
- pre-state `awaiting_reply_from === none`
- pre-state `last_character_message_at > last_user_message_at`
- 当前仍然满足 warm repair 需要的深关系和 repair window 条件

## Behavior Effect

- `limited_act_type` 仍然是 `repair_acknowledgement`
- `limited_content_frame.emotional_tone` 维持现有 `warm_reflective`
- `limited_reason_family` 从 `repair_warm` 细分出一个 user-return 分支
- `limited_decision_summary` 显式说明“用户自己回来修复”

## Explainability Additions

- `user_initiated_repair_return_window: boolean`
- `limited_reason_family = repair_user_return`
- 新 summary

## Non-Goals

- 不引入新 tone
- 不改变 residual/cooldown/cooling 的优先级
- 不把 pre-state 扩进 planner contract

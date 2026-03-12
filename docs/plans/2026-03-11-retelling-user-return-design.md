# Retelling User Return Design

## Goal

在不新增 `act_type`、不改主路由的前提下，让 limited `retelling_update` 能识别“用户自己回来听/接这个 public-life retelling”的关系信号，并把这个信号体现在更合适的 tone 和 explainability 上。

## Constraints

- 不偏离 `docs/debug/specs/alan-behavior-engine-dev-spec.md` 的 limited / explainable / state-aware 方向。
- 不扩第二生成器。
- 不引入第二套 planner。
- 不为了这个切片扩大公开 API 稳定承诺。

## Problem

当前 limited `retelling_update` 已经能区分：

- stronger return vs ambient return
- bright vs quiet retelling
- momentum cooling guard

但它还不能区分两种不同的 user re-entry：

1. 用户只是发来一个当前回合消息，关系仍然未形成真实 reciprocity / return window
2. 角色上一次已经先说完，之后用户自己回来，这类回归本身就是一个低风险、高价值的 relationship signal

这导致 retelling explainability 还缺一层“用户主动回来承接分享”的关系语义。

## Chosen Approach

把这个信号限定在 limited-entry / runtime explainability 层，而不是把 planner contract 扩成需要 pre-state。

理由：

- 该信号依赖 pre-ingestion 的时序关系，limited-entry 已经同时掌握 pre-state 与 processed state。
- planner 当前只看 `state + interpretation + retelling_hook`，为了这一个小切片把 pre-state 引入 planner，会扩大 contract 面。
- 这个切片只需要让 limited retelling 在现有 act 路由内更 relationship-aware，不需要新的 planner authority。

## Detection Rule

定义 `user_initiated_retelling_return_window`：

- `pending retelling hook` 存在
- 当前 trigger 为 `user_message`
- pre-state `awaiting_reply_from === 'none'`
- pre-state `last_character_message_at > last_user_message_at`

这表示：上一轮最后是角色说话，当前没有一个明确挂起的“等用户回复”窗口，但用户后来自己回来了。

## Behavioral Effect

### Stronger retelling

对于 `primary_encounter_return` 或 `retelling_pressure === high`：

- 仍然维持 `retelling_update`
- 不直接越级到现有最亮的 `bright_return`
- 在 limited path 中允许更暖一点的 retelling explainability，并为 future fallback / enforcement 暴露更明确的关系语义

### Ambient retelling

对于 `ambient_return + low`：

- 仍保持 understated
- 但当用户是自己回来时，可以从纯 `quiet_observational` 向更愿意分享的暖态轻微上提

## Explainability Additions

新增 limited decision-basis 字段：

- `user_initiated_retelling_return_window: boolean`

并据此细分：

- `limited_decision_summary`
- `limited_reason_family`

注意：

- 这些字段仍属于 internal debug / audit surface
- 不将其表述成长期公共稳定契约

## Test Plan

1. limited-entry 单测
   锁住 “用户自己回来 + pending retelling hook” 的信号识别
2. runtime 集成测试
   锁住 stronger retelling 和 ambient retelling 在该窗口下的 explainability / tone
3. api-v1 契约测试
   锁住新 decision-basis 布尔字段在 response / trace detail 中存在

## Non-Goals

- 不增加新 `act_type`
- 不修改 `ACT_TYPE_RULES` 路由优先级
- 不把 pre-state 传入 planner
- 不修改 public-life persistence contract

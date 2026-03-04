# Alan 目标/动机系统 PRD v1

> 日期：2026-03-04
> 状态：评审后执行
> 范围：Alan 引擎内的目标设定、运行时切换、主动触发联动

---

## 1. 背景与目标

Alan 作为情感陪伴引擎，需要支持可运营、可切换、可审计的“目的/动机”系统，以满足多业务场景：

1. 纯陪伴：提升用户愉悦、关系连续性。
2. 商业目标：在不破坏陪伴体验的前提下，适度引导付费。
3. 垂直场景：例如宠物安全引导、康复辅助等任务型目标。

本 PRD 目标：

1. 提供“主目标 + 辅目标”双层模型（最多两层，不做固定全局优先级）。
2. 目标可通过控制台开启、关闭、切换。
3. 支持“任务完成后自动回归角色原生目标”。
4. 完成判定默认走规则引擎（非 LLM），当完成且置信度 >= 0.7 才自动切换。

---

## 2. 已确认约束（本次评审结论）

1. 目标模式采用 `B 半隐式`：对用户不强披露商业意图，对系统必须可治理、可审计。
2. 目标不是写死一个：必须支持多目标、多业务域扩展。
3. 支持主目标与辅目标，仅两层。
4. 自动关闭/切换触发条件：`任务已完成 && 置信度 >= 0.7`。
5. 默认动作不是“关闭到空白”，而是回归角色卡原生目标。
6. 作用域默认 `per-user`。
7. `per-user` 标识默认使用 `x-alan-client-id`。
8. 商业场景默认规则：`最近购买窗口 = 7 天`。

---

## 3. 概念模型

### 3.1 Goal（目标）

每个目标至少包含：

1. `id`：目标唯一标识。
2. `domain`：目标域（companion/commercial/therapy/safety/...）。
3. `enabled`：是否启用。
4. `intent_profile`：表达策略（显式/半隐式）。
5. `task_definition`：目标任务定义。
6. `completion_criteria`：规则化完成条件。
7. `confidence_threshold`：默认 0.7。
8. `on_complete`：完成后动作（本期默认支持回归 baseline）。

### 3.2 Goal Stack（目标栈）

1. `primary_goal`：主目标（必有）。
2. `secondary_goal`：辅目标（可空）。
3. `source`：`baseline`（角色原生）或 `mission`（控制台覆盖）。

### 3.3 Baseline vs Mission

1. Baseline：角色卡自带原生目标（长期人格轨道）。
2. Mission：控制台下发的临时任务目标（主/辅）。
3. Mission 完成后自动切回 Baseline。

---

## 4. 功能需求

### 4.1 控制台能力

1. 设置主目标、辅目标（用户级）。
2. 开启/关闭目标。
3. 手动切换回角色原生目标。
4. 查看目标状态与完成度置信度。
5. 查看审计日志（触发原因、切换原因）。

### 4.2 自动机制

1. 每次事件处理后更新目标进度。
2. 当 `completed && confidence >= 0.7` 时执行 `on_complete`。
3. 默认 `on_complete = switch_to_baseline`。
4. 商业常见规则：用户近 7 天已购买时自动关闭或降权商业辅目标。

### 4.3 主动触发联动

1. 主动触发时读取当前有效目标栈。
2. 触发决策与消息内容必须受主目标约束。
3. 辅目标仅在主目标保持有效时才可参与。
4. 触发元数据记录 `primary_goal/secondary_goal/goal_source`。

---

## 5. 三套实现方案

## 方案 A（先落地，推荐）

### A.1 核心思路

1. 使用文件化配置与状态（`internal/goals.json` + `internal/goals-state.json`）。
2. 新增轻量规则评估器（事件计数/时间窗/购买窗口）。
3. 在 `engine.run()` 中集成目标评估与自动回归逻辑。

### A.2 优点

1. 开发快，改动集中。
2. 可审计、可回滚。
3. 能快速支持主/辅目标与 7 天购买规则。

### A.3 局限

1. 规则表达能力有限（复杂组合不优雅）。
2. 文件状态并发鲁棒性一般（后续需升级）。

### A.4 适用阶段

1. 立即上线灰度。
2. 作为 B/C 的过渡基础。

---

## 方案 B（中期稳健）

### B.1 核心思路

1. 目标定义与运行时状态迁移到 SQLite。
2. 引入可版本化规则引擎与状态机。
3. 控制台支持回放式审计与任务历史追踪。

### B.2 优点

1. 数据一致性和并发鲁棒性更高。
2. 多目标管理更清晰。
3. 便于扩展多租户与运营后台。

### B.3 局限

1. 开发成本和迁移成本高于 A。
2. 上线周期更长。

### B.4 适用阶段

1. A 验证完成后 1-2 周进入。

---

## 方案 C（长期扩展）

### C.1 核心思路

1. 目标系统插件化：不同 domain 使用独立 Goal Handler。
2. 支持跨业务线策略包（商业/康复/安全/IoT）。
3. 支持更复杂目标编排与实验框架。

### C.2 优点

1. 长期扩展性最强。
2. 不同业务域可独立迭代。

### C.3 局限

1. 架构复杂度显著上升。
2. 维护成本高，需更成熟工程体系。

### C.4 适用阶段

1. B 稳定后，再按业务增长逐步演进。

---

## 6. 本轮执行范围（确定）

本轮仅实现 **方案 A**，要求：

1. 支持主/辅目标设定与切换。
2. 支持 per-user 状态（`x-alan-client-id`）。
3. 支持完成判定与 `confidence >= 0.7` 自动回归 baseline。
4. 支持购买窗口 7 天规则（默认）。
5. 提供最小 API 供控制台调用。
6. 输出审计元数据到 trace/event metadata。

---

## 7. 关键数据结构（A 版）

1. `internal/goals.json`
- baseline 目标栈
- mission 覆盖规则
- completion 规则模板
- `purchase_window_days` 默认 7

2. `internal/goals-state.json`
- per-user 活跃目标栈
- per-goal 进度（计数、时间戳、confidence、completed）
- 最后自动切换记录

---

## 8. 验收标准（A 版）

1. 控制台/API 可设置主/辅目标并即时生效。
2. 用户级隔离：用户 A 的目标变更不影响用户 B。
3. 任务完成且置信度 >= 0.7 时自动回归角色原生目标。
4. 购买后 7 天内商业辅目标自动关闭或降权（按规则配置）。
5. 主动触发链路带出目标元数据，审计可追踪。
6. 核心测试通过（unit + route + e2e）。

---

## 9. 风险与应对

1. 风险：规则配置错误导致误切换。
- 应对：加 dry-run 校验与审计日志。

2. 风险：用户标识缺失导致状态错绑。
- 应对：默认 `x-alan-client-id`，缺失时回退 `default` 并记录 warning。

3. 风险：商业目标影响陪伴体验。
- 应对：主目标约束优先，辅目标可被规则自动熄火。

---

## 10. 里程碑

1. M0：完成 A 版后端与最小 API。
2. M1：接控制台 UI，完成运营可配置闭环。
3. M2：评估是否升级到 B（SQLite 状态机）。

---

## 11. 运行排障：Mission 自愈（Self-heal）

### 11.1 触发条件

当用户状态是 `source=mission`，但 mission 引用的 goal 不合法时（例如：
goal 不存在、被禁用、主辅相同），运行时会自动执行以下动作：

1. 将 `active` 重置为 baseline。
2. 清空 `mission` 覆盖。
3. 追加审计记录，`reason=mission_invalid_reset_to_baseline`。

### 11.2 触发时机（读取路径）

以下读取路径会触发状态归一化与自愈检查：

1. `GET /api/v1/goals/state`（内部 `/admin/goals/state`）。
2. `GET /api/v1/goals/audit`（内部 `/admin/goals/audit`）。
3. `GET /api/v1/debug/export`（读取 `goals.active` 与 `goals.audit` 时）。

### 11.3 排障与审计定位

1. 先看 `goals.active.source` 是否回到 `baseline`。
2. 检查审计条目：
   `reason=mission_invalid_reset_to_baseline`。
3. 查看 `details.error`，确认具体非法原因（常见为 `unknown_goal`、主辅冲突等）。
4. 若需快速导出定位，可使用：
   `GET /api/v1/debug/export?goal_user_id=<user>&goal_audit_reason=mission_invalid_reset_to_baseline&goal_audit_limit=20`。

### 11.4 运维建议

1. 控制台下发 mission 前先做 goal id 存在性与启用态校验。
2. 当审计中出现该 reason 时，优先修复配置源（`goals.json` 或控制台 mission payload），避免重复自愈抖动。

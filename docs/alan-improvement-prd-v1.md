# Alan 改进 PRD（讨论稿 v1）

> 日期：2026-03-02  
> 状态：待确认（文档确认后再进入开发）  
> 适用范围：`/alan` 当前代码基线（最小增量改造，不重写）

---

## 1. 目标与原则

### 1.1 目标

在不推翻现有 Alan 架构的前提下，提升“拟人化情绪连续性”和“行为触发真实感”，并修复已识别的关键链路缺陷，使其在实际体验上稳定优于当前基线。

### 1.2 核心原则

1. **不重写**：最大化复用现有模块（pipeline / emotion_state / impulse / action / preset-import）。
2. **最小增量**：先修关键逻辑与一致性，再增加新能力。
3. **可回滚**：新能力默认可关闭，保证旧卡与旧数据可运行。
4. **可验证**：每个改进项必须有可测验收标准。

---

## 2. 当前共识（来自讨论）

1. Alan 方向正确：时间-事件-情绪-行为闭环有潜力形成 ST 的差异化优势。
2. 现阶段还不是“全面碾压 ST”状态，需先补关键实现缺口。
3. 情绪模型应区分“可计算核心”与“可表达标签”。
4. `custom_emotions` 必须进入引擎主链路，不能停留在配置层。
5. 记忆慢变量建议一期采用 **2 个分池**（非 3 个，控制复杂度）。
6. ST 预设导入已实现主流程，但存在运行时生效一致性问题（preset 缓存）。

---

## 3. 改进范围（In Scope）

### 3.1 行为决策逻辑修正（高优先级）

将当前行为决策对齐 PRD 语义：

1. `user_message/direct_message` 不再“总是 reply”。
2. 恢复 `suppress / hesitate / reply` 的阈值分段与连续 hesitate 上限机制。
3. `heartbeat/cron` 保持二值触发（reply/suppress）。

目标：让“想说但没说”“长期压抑后爆发”成为可观察行为。

---

### 3.2 ST 预设热切换一致性（高优先级）

修复预设激活后运行时不生效问题：

1. 预设激活时触发 pipeline preset cache 失效或热重载。
2. 保证 `/admin/presets/:id/activate` 后下一条请求即可生效。
3. 保留现有导入/映射机制，不改变 API 形态。

---

### 3.3 情绪模型演进（一期：保持兼容）

#### 3.3.1 短期策略（一期）

保留现有 6 维基础情绪计算主链路，先增强“慢变量层”与 custom 接入，不做大规模维度替换。

#### 3.3.2 中期策略（二期规划）

评估切换到“最小核心维度集合（5 维）”：

- `valence`
- `arousal`
- `dominance`
- `affiliation`
- `certainty`

并通过标签映射表达更细情绪（嫉妒、羞耻、失望等）。

---

### 3.4 `custom_emotions` 引擎化（高优先级）

#### 3.4.1 类型分层

每个 custom 条目需声明类型：

1. `affect`：可直接参与情绪/冲动计算。
2. `preference`：偏好型变量，主要通过投影影响核心情绪。
3. `motif`：主题/叙事偏置变量，优先影响表达与触发器。

#### 3.4.2 统一更新公式

`new = clamp(range, baseline + (old-baseline)*exp(-dt/half_life) + event_delta)`

`event_delta` 由以下叠加：

1. S1 结构化输出（`custom_deltas`）
2. 本地规则触发（关键词/语义触发）

#### 3.4.3 投影机制

custom 不直接替代核心情绪，而是通过 `projection` 影响核心维度：

`core_delta += custom_delta * projection_weight`

示例：`kitty_affinity`（preference）可投影到 `joy/trust/anxiety`。

#### 3.4.4 护栏

1. 每轮 `|delta| <= max_step`
2. custom 条目数量上限（一期建议 <= 12）
3. 投影权重上限与总和约束
4. 未知字段忽略并记录 debug 日志

---

### 3.5 记忆慢变量（Memory Pool）一期引入（高优先级）

采用 2 池方案：

1. `attachment_pool`：长期靠近/依恋/牵引
2. `stress_pool`：长期压力/耗竭/怨气

#### 3.5.1 与现有结构关系

1. 在 `emotion_state` 扩展 `memory_pools` 字段（默认值保证兼容）。
2. 现有 suppression 累积语义并入 `stress_pool` 权重体系。
3. 在 impulse 计算新增小权重项 `memory_pressure`，不改主公式主体。

#### 3.5.2 分期策略

一期：pool 进入冲动计算。  
二期：WI 增加 pool 条件（`pool_conditions`）。

---

### 3.6 认知滤镜-反馈闭环强化（中优先级）

在现有 System1 基础上强化三点：

1. 认知解释层参数化（同事件对不同角色的解释差异更稳定）。
2. 行为后反馈事件显式化（行为输出可进入后续 event 队列）。
3. 记忆蓄水池与行为反馈共同形成闭环验证指标。

---

## 4. 不在本次范围（Out of Scope）

1. 全量重构为全新情绪引擎（推翻现有 6 维实现）。
2. 一次性引入 3+ memory pools。
3. 全链路重写 social/event-bus 架构。
4. 追求“真实意识”或不可计算主观体验建模。

---

## 5. 里程碑（建议）

### M1（稳定性修复）

1. 行为决策边界修复（hesitate/suppress/reply）
2. preset 激活热生效修复
3. 回归测试通过（含兼容性）

### M2（能力增强一期）

1. custom_emotions 主链路接入（含护栏）
2. 2 memory pools 接入 impulse
3. 可观测指标补齐（pool 与行为触发）

### M3（评估与扩展）

1. A/B 对比 ST（目标卡组）
2. 评估是否进入 5 维核心迁移（二期）
3. 评估是否扩展 WI pool 条件

---

## 6. 验收标准（Acceptance Criteria）

### 6.1 功能一致性

1. `user_message` 场景可出现可解释的 hesitate/suppress/reply 分布。
2. `/admin/presets/:id/activate` 后下一条请求立即体现新预设。
3. custom 配置（含 `preference` 示例）可稳定影响情绪/行为，不崩溃。
4. memory pools 在多轮对话后对触发概率有可观测影响。

### 6.2 兼容性

1. 无 custom、无 pools 的旧卡行为与当前基线偏差可控。
2. 旧 `emotion_state.md` 自动补默认字段成功。
3. 关键接口不破坏现有调用方式。

### 6.3 质量与稳定性

1. 单测/集成测试通过。
2. 关键路径新增测试：行为边界、preset 热生效、custom 护栏、pool 演化。
3. 降级逻辑保持有效（S1/S2/embedding 故障时不致死）。

---

## 7. 风险与应对

1. **风险**：参数过多导致行为不可预测  
   **应对**：严格默认值 + 权重上限 + feature flag。

2. **风险**：新慢变量破坏现有角色风格  
   **应对**：小权重接入、A/B 对比、按角色逐步启用。

3. **风险**：custom 被滥用导致情绪爆炸  
   **应对**：`max_step` + 投影上限 + 条目数量上限 + fallback。

---

## 8. 决策记录（本轮讨论）

1. 不重写 Alan。
2. 一期 memory pools 采用 2 池（attachment/stress）。
3. `custom_emotions` 必须引擎化，且采用类型分层与投影机制。
4. preset 热切换不生效判定为 bug，需要修复。
5. 先做“可计算拟人连续性”，不讨论“真实意识”。

---

## 9. 下一步（文档确认后）

1. 先做 M1（修 bug + 行为边界修正）再做 M2（custom + pools）。
2. 每个改动先补测试再改实现，避免“体感提升但不可回归”。
3. 完成后做一轮 Alan vs ST 对比评估，决定是否推进 M3。


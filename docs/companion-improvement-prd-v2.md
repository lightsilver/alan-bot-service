# Alan 陪伴优先改进 PRD v2

> 日期：2026-03-03  
> 状态：评审通过后执行  
> 适用仓库：`/alan`  
> 目标周期：2026-03-03 至 2026-04-30（分阶段推进）

---

## 1. 背景与目标

### 1.1 背景

当前项目已经形成共识：Alan 的目标不是在“写作质量”上超过 ST，而是在“情感陪伴体验”上超过 ST 与同类产品。

因此，评估标准应从“文本是否漂亮”转为“关系是否真实、连续、可持续”。

### 1.2 北极星目标（North Star）

在不重写现有架构的前提下，让角色具备三种可感知能力：

1. **会想你**：用户沉默时，角色能在合适时机主动发起联系。
2. **记得你**：角色能持续记住事实、情节、情感与承诺，并在后续互动中自然调用。
3. **有自己的生活**：角色不是“等用户说话”的被动体，而是有时间轨迹与生活事件的主动体。

### 1.3 业务成功定义（Companion Success）

以 30 天陪伴体验作为主评估窗口，新增以下核心指标：

1. **被理解感**（Perceived Understanding）
2. **继续聊天意愿**（Re-engagement Intent）
3. **关系连续性**（Relational Continuity）
4. **角色独特性**（Character Distinctiveness）
5. **打扰可接受度**（Non-intrusive Proactivity）

---

## 2. 现状基线与关键问题

### 2.1 已确认的断链/错配（代码层）

1. **`social_actions` 在 S1 sanitize 断链**  
   `src/coordinator/system1/client.ts` 的 `sanitizeOutput()` 未保留 `social_actions`，导致 `pipeline.ts` 社交动作消费逻辑无法触发。

2. **`custom_deltas` 链路名义存在、实际不可达**  
   `pipeline.ts` 有 `extractSystem1CustomDeltas()`，但 `System1Output` 和 S1 tool schema 未定义 `custom_deltas`，LLM 无法产出该字段。

3. **角色级冲动阈值未接入决策**  
   `pipeline.ts` 当前直接使用全局 `this.config.fire_threshold`，忽略卡片导入的 `behavioralConfig.thresholds.fire`。

4. **主动调度在“无事件空窗期”续调策略错误**  
   `engine.ts` 使用 `!lastScheduledMs` 判断是否 reschedule。`lastScheduledMs` 一旦赋值后不会清空，导致空窗期可能不续调，主动消息最该触发时反而停摆。

### 2.2 设计重心错配（产品层）

1. 现有质量守卫（如 anti-possessive、部分 banned words）在“文学写作场景”有效，但在“亲密陪伴场景”可能压制角色真实亲密表达。
2. 主动消息、结构化记忆、角色自主生活是胜负手，但当前实现深度不足。

### 2.3 现有资产（可复用）

1. S1/S2 双阶段架构可保留，S1 作为“内心活动引擎”具备正确方向。
2. `proactive/scheduler.ts` 已有较完整单测（非零基础）。
3. emotion/impulse/wi/action 管线已成型，适合增量演进而非推翻重做。

---

## 3. 产品策略与范围

### 3.1 总策略：两条线并行

1. **短期修管道（P0）**：让已有陪伴能力真实可运行。
2. **中期加能力（P1/P2）**：让角色在“主动、记忆、生活轨迹”上形成差异化。

### 3.2 In Scope

1. 链路修复（social_actions/custom_deltas/threshold/scheduler）。
2. 陪伴模式下的质量守卫分层与可配置化。
3. 主动消息触发能力重构（情绪+时间+记忆）。
4. 结构化记忆（事实/情节/情感/承诺）。
5. 角色自主生活模拟（heartbeat 驱动 life events）。
6. 前端/接口最小适配（主动消息送达、typing、已读状态）。

### 3.3 Out of Scope（本轮不做）

1. 全架构重写。
2. 追求写作评分对 ST 的全面超越。
3. 一次性引入复杂社会仿真系统（保持 MVP 迭代）。

---

## 4. 分阶段执行方案

## P0（本周）：打通陪伴主链路

### P0-1 social_actions 穿透修复

- 修改点：
  - `src/coordinator/system1/client.ts`
  - `src/coordinator/system1/__tests__/system1.test.ts`
- 目标：S1 输出的 `social_actions` 能被 pipeline 消费并生成 `post_moment/comment/like` action。
- 验收：
  1. 单测覆盖 sanitize 保留该字段。
  2. pipeline 集成测试验证 action 被创建。

### P0-2 角色阈值接入行为决策

- 修改点：
  - `src/coordinator/pipeline.ts`
  - `src/card-import/*`（仅若需补齐读取/默认值逻辑）
- 目标：`behavioralConfig.thresholds.fire` 覆盖全局阈值。
- 验收：
  1. 不同角色阈值下同事件决策分布显著不同。
  2. 未配置角色回退全局默认，兼容旧卡。

### P0-3 proactive 空窗续调修复

- 修改点：
  - `src/server/engine.ts`
  - `src/__tests__/e2e-proactive-lifecycle.test.ts`
- 目标：无社交事件、无用户发言时，调度仍持续运行。
- 验收：
  1. 新增用例覆盖“空窗期连续 tick”。
  2. 无 event 时仍会安排下一次调度。

### P0-4 陪伴模式质量守卫降压

- 修改点：
  - `src/quality/guards.ts`
  - `src/quality/banned-words.ts`
  - `src/coordinator/pipeline.ts`（模式开关注入）
- 目标：新增 `companion_mode` 下的 guard profile，放松 anti-possessive 与部分模板词限制（受安全边界约束）。
- 验收：
  1. companion 模式可产出更自然亲密表达。
  2. 不突破安全边界（控制、威胁、操纵表达仍禁止）。

---

## P1（两周内）：让主动陪伴可感知

### P1-1 S1 custom_deltas 正式接入

- 修改点：
  - `src/coordinator/system1/schema.ts`
  - `src/types/index.ts`
  - `src/coordinator/system1/client.ts`
  - `src/coordinator/pipeline.ts`
- 目标：S1 可输出 `custom_deltas`，进入 custom emotion 演化链路。
- 验收：
  1. schema/type/sanitize 全链路一致。
  2. 集成测试验证 delta 能驱动 custom state 变化。

### P1-2 主动消息触发重构（v1）

- 修改点：
  - `src/proactive/scheduler.ts`
  - `src/server/engine.ts`
  - 新增 `src/proactive/triggers/*`
- 能力目标：
  1. 时间触发（早安/夜间降频/长时间未互动）。
  2. 情绪触发（longing、stress、attachment 与触发阈值）。
  3. 记忆触发（承诺到期提醒、关键事件回访）。
- 验收：
  1. 触发日志可解释（为何触发/为何没触发）。
  2. 打扰率在可控区间（见指标）。

### P1-3 评估体系从写作分切到陪伴分

- 修改点：
  - `test-workspace/*` 评测脚本
  - 新增 `docs/companion-eval-metrics-v1.md`
- 目标：A/B 的主指标改为陪伴体验指标。
- 验收：
  1. 输出统一评分报表（含样本日志）。
  2. 能区分“写得好”和“陪伴好”的差异。

---

## P2（1 个月）：建立护城河能力

### P2-1 结构化记忆系统（四层）

- 记忆层次：
  1. 事实记忆（profile）
  2. 情节记忆（episodes）
  3. 情感记忆（affective traces）
  4. 承诺记忆（commitments）
- 修改点：
  - `src/action/adapters/memory.ts`
  - `src/storage/*`
  - 新增 `src/memory/*`
- 验收：
  1. 角色可在跨天对话中稳定回忆关键事实与承诺。
  2. 记忆提取具备优先级与过期策略。

### P2-2 角色自主生活模拟（Life Loop）

- 修改点：
  - 新增 `src/life-loop/*`
  - `src/server/engine.ts` heartbeat 链路挂接
- 目标：用户离线时，角色可产生低频生活事件并影响后续对话。
- 验收：
  1. life events 不喧宾夺主，不抢主对话。
  2. 下次会话能自然提及并与用户信息产生交集。

### P2-3 前端陪伴能力适配

- 目标：主动消息、typing、已读状态可见且体验闭环。
- 修改点：
  - `dashboard/src/*` 与 API 对接
- 验收：
  1. 主动消息可送达、可追踪、可静音。
  2. typing/read 状态稳定可用。

---

## 5. 并行开发组织（接口先行）

### 5.1 Workstream 划分

1. **WS-A（P0 链路修复）**
2. **WS-B（P1 主动触发 + custom_deltas）**
3. **WS-C（P2 记忆 + life loop + 前端适配）**

### 5.2 接口契约

1. `System1Output` 作为跨流共享契约，字段新增走版本化评审。
2. `EmotionSnapshot` 与 `Action` 类型变更需提前发布迁移说明。
3. 主动触发器输出统一 `TriggerDecision`（触发原因 + 置信度 + 推荐动作）。

### 5.3 分支保护建议

1. 每个流独立分支 + 独立 worktree。
2. 合并顺序：`WS-A` → `WS-B` → `WS-C`（避免上游契约反复变动）。
3. 每流至少一个 e2e 用例作为门禁。

---

## 6. 指标与验收门槛

### 6.1 功能门槛

1. 断链修复全部有测试覆盖。
2. 主动消息在空窗期可持续触发且可解释。
3. 记忆系统支持跨会话召回承诺。

### 6.2 体验门槛（A/B）

1. 被理解感：相较基线 +15% 以上。
2. 想继续聊：相较基线 +12% 以上。
3. 角色独特性：相较基线 +10% 以上。
4. 打扰投诉率：不高于基线 +2%。

### 6.3 稳定性门槛

1. 核心 e2e 套件通过率 >= 95%。
2. 主动调度链路无“静默停摆”故障。
3. 兼容旧卡与旧快照（字段缺失时有默认回退）。

---

## 7. 风险与应对

1. **风险：主动消息过多引发打扰**  
   应对：频率上限、时段静默、用户可配置静音策略。

2. **风险：亲密表达放松导致安全问题**  
   应对：保留硬安全词典与行为边界，只放松“风格层”而非“安全层”。

3. **风险：多流并行导致接口漂移**  
   应对：每周接口评审会 + schema contract tests。

4. **风险：记忆系统复杂度过高拖慢进度**  
   应对：先做四层最小可用数据结构，再补检索优化。

---

## 8. 里程碑与节奏

1. **M0（本周末）**：P0 完成并可回归。  
2. **M1（+2 周）**：P1 可上线灰度。  
3. **M2（+4~6 周）**：P2 形成可演示差异化闭环。

每周固定输出：

1. 进度板（完成/阻塞/风险）
2. 指标板（陪伴指标 + 稳定性指标）
3. 下周接口变更清单

---

## 9. 本轮执行清单（可直接立项）

1. `P0-001` 修复 `sanitizeOutput` 的 `social_actions` 透传并补测试。  
2. `P0-002` 接入角色级 `fire_threshold` 并补决策差异测试。  
3. `P0-003` 修复 proactive 空窗续调并补 e2e。  
4. `P0-004` companion mode guard profile 与回归测试。  
5. `P1-001` `custom_deltas` schema/type/sanitize/pipeline 全链路打通。  
6. `P1-002` 主动触发器 v1（时间+情绪+记忆）与解释日志。  
7. `P1-003` A/B 指标改造与陪伴评分看板。  
8. `P2-001` 结构化记忆四层模型与读写 API。  
9. `P2-002` life loop MVP（heartbeat 生成生活事件）。  
10. `P2-003` 前端主动消息与状态信号闭环。

---

## 10. 决策结论

1. PRD 初衷（融合 OpenClaw + ST）方向不需要推翻，但必须明确“陪伴优先”。
2. “修管道”和“加能力”不是二选一，而是先后并行：P0 保证可运行，P1/P2 建立护城河。
3. 本 PRD v2 可作为后续任务拆分、跨角色协作与验收对齐的统一基线。

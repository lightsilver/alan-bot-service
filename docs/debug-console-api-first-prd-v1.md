# Alan Debug Console PRD（API-First，v1）

> 日期：2026-03-02  
> 状态：Draft（待评审）  
> 适用范围：`/alan`（dashboard + server）  
> 分支：`feat/debug-console-mvp`

---

## 1. 背景与问题

当前 Alan 已具备部分管理页面（导入卡片、模型管理、聊天、状态查看），但调试体验仍不完整：

1. 世界书（Worldbook）缺少独立导入与开关能力。
2. 调试动作（手动触发事件、查看决策链路、故障注入）不成体系。
3. 前端功能与后端能力存在耦合风险，缺少统一的“可上线复用 API 契约”。

本 PRD 目标是建设一个 **API-first 的调试控制台**：前端仅作为调用方，后端接口可直接复用于正式项目上线。

---

## 2. 目标

### 2.1 产品目标

1. 在一个调试前端内完成角色运行所需核心操作：导入、选择、配置模型、发起对话、观察状态。
2. 每项前端能力对应明确后端 API（含输入输出契约），可独立被正式业务系统复用。
3. 新增调试能力支持快速定位问题：事件重放、决策剖析、WI 命中解释、故障注入。

### 2.2 工程目标

1. API 版本化（`/api/v1`），支持向后兼容演进。
2. 统一返回结构与错误码，降低跨端对接成本。
3. 调试高风险接口可通过配置开关禁用（生产安全）。

---

## 3. 用户与使用场景

### 3.1 用户角色

1. 引擎开发者：调参、排查逻辑问题。
2. 运维/部署人员：验证模型连通性、切换模型、检查状态。
3. 产品/运营：导入内容资产并做基础对话验收。

### 3.2 核心场景

1. 导入角色卡 + 世界书 + 预设，激活组合并验证响应。
2. 粘贴供应商配置文本（endpoint/api/model），自动解析并连通性测试后入库。
3. 选择 S1/S2 模型并立即生效。
4. 发消息并观察实时 emotion/impulse/decision 变化。
5. 手动触发 `heartbeat/cron/social` 事件验证行为边界。

---

## 4. 范围

### 4.1 In Scope（本期）

1. 导入中心
   - 角色卡导入、激活
   - 预设导入、激活、启用/禁用
   - 世界书导入、激活、启用/禁用
2. 模型中心
   - 粘贴配置自动解析
   - 连通性探测
   - 模型入库与 S1/S2 指派
3. 对话中心
   - 调用 Alan 引擎会话（流式）
   - 会话历史与会话列表
4. 状态中心
   - 实时状态聚合（emotion/impulse/card/preset/models/session）
   - 指标与最近运行信息
5. 调试中心（Debug）
   - 手动触发事件（simulate run）
   - 决策链路回放（trace）
   - WI 命中解释（explain）
   - 可控故障注入（feature-gated）

### 4.2 Out of Scope（本期不做）

1. UI 风格重设计（以功能可用为优先）。
2. 移动端深度适配（保留可用，不做专门优化）。
3. 多租户权限系统（本期仅单实例鉴权）。
4. 完整 AB 测试平台。

---

## 5. 信息架构（前端）

1. `/import`
   - 卡片、世界书、预设三标签页
   - 列表 + 激活 + 启用开关
2. `/models`
   - Quick Setup（粘贴解析 + 探测）
   - 已保存模型列表
   - S1/S2 当前激活模型
3. `/chat`
   - 对话窗口
   - 侧栏状态面板
4. `/debug`
   - 手动事件触发
   - 决策 trace 查看
   - WI explain
   - 故障注入开关（仅 debug mode）

---

## 6. API 设计原则

1. 统一前缀：`/api/v1`
2. 统一响应结构：
   - 成功：`{ ok: true, data: ... }`
   - 失败：`{ ok: false, error: { code, message, details? } }`
3. 幂等语义：
   - `activate`、`enable`、`disable` 可重复调用，结果一致。
4. 兼容策略：
   - 新字段只增不删
   - 废弃字段至少经历一个小版本过渡
5. 可观测性：
   - 关键 API 写 metrics 与操作日志

---

## 7. API 清单（v1）

以下包含“保留并标准化现有接口”与“新增接口”。

### 7.1 资产管理（Cards / Presets / Worldbooks）

#### Cards（标准化现有）

1. `GET /api/v1/cards`
2. `POST /api/v1/cards/upload`（multipart，field=`card`）
3. `GET /api/v1/cards/:id`
4. `POST /api/v1/cards/:id/activate`

#### Presets（标准化 + 开关）

1. `GET /api/v1/presets`
2. `POST /api/v1/presets/upload`（multipart，field=`preset`）
3. `GET /api/v1/presets/:id`
4. `POST /api/v1/presets/:id/activate`
5. `POST /api/v1/presets/:id/enable`
6. `POST /api/v1/presets/:id/disable`

#### Worldbooks（新增）

1. `GET /api/v1/worldbooks`
2. `POST /api/v1/worldbooks/upload`（multipart，field=`worldbook`，支持 ST world/lorebook json）
3. `GET /api/v1/worldbooks/:id`
4. `POST /api/v1/worldbooks/:id/activate`
5. `POST /api/v1/worldbooks/:id/enable`
6. `POST /api/v1/worldbooks/:id/disable`

---

### 7.2 模型管理（Models）

1. `POST /api/v1/models/parse`  
   - 输入：任意配置文本  
   - 输出：`base_url/api_key/model/api_format`
2. `POST /api/v1/models/probe`  
   - 输入：`base_url, api_key`  
   - 输出：`detected_format, models[], test_reply`
3. `GET /api/v1/models`
4. `POST /api/v1/models`
5. `PUT /api/v1/models/active`
6. `DELETE /api/v1/models/:id`

---

### 7.3 对话与会话

1. `POST /api/v1/chat/messages`（内部标准接口，前端优先用此接口）
2. `POST /api/v1/chat/messages/stream`（SSE）
3. `GET /api/v1/chat/sessions`
4. `GET /api/v1/chat/history`

说明：对外 Anthropic 兼容接口 `/v1/messages` 继续保留，用于外部客户端兼容。

---

### 7.4 状态与调试

1. `GET /api/v1/state`  
   - 聚合状态（emotion/impulse/wi/card/preset/models/session/uptime）
2. `GET /api/v1/metrics?last=N`
3. `POST /api/v1/debug/simulate`  
   - 手动触发事件：`user_message/heartbeat/cron/social_notification/...`
4. `GET /api/v1/debug/traces?last=N`
5. `GET /api/v1/debug/traces/:trace_id`
6. `POST /api/v1/debug/wi/explain`
7. `POST /api/v1/debug/faults`（可选，debug mode only）
8. `GET /api/v1/debug/export`（导出诊断包）

---

## 8. 数据模型（新增/调整）

### 8.1 worldbook manifest（新增）

`workspace/internal/worldbooks/manifest.json`

```json
{
  "worldbooks": [
    {
      "id": "uuid",
      "name": "x",
      "file": "uuid.json",
      "active": true,
      "enabled": true,
      "imported_at": "ISO8601",
      "entry_count": 123
    }
  ]
}
```

### 8.2 preset manifest（扩展）

新增 `enabled: boolean` 字段；兼容旧数据默认 `true`。

### 8.3 trace record（新增）

建议落地为 JSONL（轻量）：

`workspace/internal/debug-traces.jsonl`

每条至少包含：

1. `trace_id`
2. `timestamp`
3. `event`
4. `system1_output_raw`（可裁剪）
5. `emotion_before/after`
6. `impulse_components`
7. `decision`
8. `wi_candidates/activated`
9. `actions`

---

## 9. 关键交互流程

### 9.1 模型 Quick Setup

1. 用户粘贴配置文本
2. 调 `POST /models/parse`
3. 用户确认/编辑后调 `POST /models/probe`
4. 调 `POST /models` 保存
5. 调 `PUT /models/active` 指派 S1 或 S2

### 9.2 资产组合激活

1. 激活角色卡
2. 激活世界书（可 enabled=false）
3. 激活预设（可 enabled=false）
4. 下一条消息立即按最新组合生效（需后端 cache invalidate/热加载）

### 9.3 调试单步运行

1. 用户在 Debug 页面填写事件类型/内容
2. 调 `POST /debug/simulate`
3. 返回 decision + action + trace_id
4. 前端拉 `GET /debug/traces/:id` 展示完整链路

---

## 10. 安全与发布策略

1. 所有 `/api/v1/debug/*` 默认仅内网可访问。
2. 故障注入接口仅在 `ALAN_DEBUG_MODE=true` 时注册。
3. 输出中对 `api_key` 做脱敏处理（只显示前后几位）。
4. 生产环境可通过配置关闭：
   - `fault injection`
   - `raw prompt/trace detail`

---

## 11. 验收标准

### 11.1 功能验收

1. 能导入并激活 card/worldbook/preset。
2. 能对 worldbook/preset 做 enable/disable，且下一轮生效。
3. Quick Setup 可从粘贴文本解析并探测连通性，成功入库并激活 S1/S2。
4. 能稳定流式对话，且状态面板 3s 内可刷新。
5. `simulate` 可触发非用户事件并返回可复盘 trace。

### 11.2 API 验收

1. 所有新增能力均有 API，不依赖前端私有逻辑。
2. API 返回结构统一，错误码统一。
3. 提供接口文档与示例 payload（见 `docs/debug-console-api-v1-examples.md` 与 `docs/debug-console-api-v1-openapi.yaml`）。

### 11.3 质量验收

1. `npm run typecheck` 通过。
2. 核心 API 路由具备单测（至少 happy path + 错误路径）。
3. 关键流程手工 smoke 通过：
   - 导入 -> 激活 -> 对话
   - 模型 parse/probe -> 指派 -> 对话
   - simulate -> trace 查看

---

## 12. 里程碑

### M1（API 基线）

1. 统一 `/api/v1` 路由层（兼容旧路由）
2. Worldbook API 与 manifest 落地
3. preset/worldbook enable/disable

### M2（前端闭环）

1. Import 页补 worldbook 标签
2. Chat 页补资产开关与当前组合显示
3. Debug 页基础功能（simulate + traces）

### M3（增强调试）

1. WI explain
2. fault injection（feature-gated）
3. debug export bundle

---

## 13. 风险与应对

1. 风险：新增接口与旧路由并行导致行为分叉  
   应对：在服务层复用同一业务函数，路由仅做转换。

2. 风险：调试接口泄露敏感信息  
   应对：默认内网 + 脱敏 + debug mode gate。

3. 风险：资产切换不即时（缓存）  
   应对：明确 cache invalidation API 或文件变更检测机制。

4. 风险：世界书格式差异导致导入失败  
   应对：提供 parser 兼容层和导入错误详情。

---

## 14. 待你确认的决策

1. Worldbook v1 是否只支持 ST JSON（不支持其它格式）？
2. 调试 trace 是否允许保存完整 prompt（默认建议关闭，仅保存摘要）？
3. 生产环境是否完全禁用 fault injection（建议是）？
4. `enable/disable` 是否需要“会话级覆盖”（仅对当前会话生效）？v1 建议先做全局。

---

## 15. 一句话总结

本 PRD 将 Alan 调试台定义为一个 **可上线复用的 API 产品**：前端只是入口，核心能力全部通过标准化接口提供，确保后续正式项目可直接对接而无需重做业务逻辑。

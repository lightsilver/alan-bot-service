# Alan 测试复用架构 PRD（v1）

状态：Draft  
作者：Codex（与 weykon 协作）  
日期：2026-03-03

## 1. 背景与问题

Alan 后端和调试台在高频迭代中已经出现以下测试维护痛点：

1. 接口字段小幅变更会导致前端和 E2E 多处断裂（如 `debug/simulate` 返回字段收缩导致 debug 页崩溃）。
2. E2E 用例容易依赖实现细节（如“取 last=1 的 trace”），在租户隔离或并发场景下出现假阴性。
3. 新增接口时，测试脚手架重复编写，开发者每次都要从零搭建 app/engine/mock。
4. 模型供应商侧行为差异（openai/anthropic/兼容格式）导致探测、连通性、流式行为回归风险高。

本 PRD 目标是把“测试体系”升级为可复用平台，而不是继续按功能点堆散装测试。

## 2. 产品目标

### 2.1 目标

1. 后端做“向后兼容迭代”（新增字段、扩展能力）时，80% 以上既有测试无需修改。
2. 新接口加入 `api-v1` 后，开发者可在 30 分钟内接入完整契约测试。
3. dashboard E2E 对后端真实链路具备稳定覆盖，不依赖前端 route mock 才能通过。
4. 失败定位时间可控：10 分钟内能判断问题属于契约破坏、业务回归、还是测试不稳定。

### 2.2 非目标

1. 本期不做“全量 UI 像素回归”。
2. 本期不做跨浏览器矩阵扩展（默认 chromium）。
3. 本期不重写现有全部测试，只做“增量重构 + 可复用层引入”。

## 3. 用户与使用场景

### 3.1 目标用户

1. 后端开发：新增/修改路由后快速验证契约和回归。
2. 前端开发：确认页面交互仍能通过真实后端链路。
3. 维护者：在 nightly/CI 中快速判断回归来源。

### 3.2 关键场景

1. 新增 `api-v1` 路由：直接复用 contract runner 模板生成测试骨架。
2. 模型探测策略调整：同一 conformance 套件自动覆盖 openai/anthropic。
3. 多租户逻辑变更：共享 fixture 确保 tenant 隔离语义不回退。
4. 调试页能力扩展：E2E 步骤复用，避免每个场景重写 UI 操作代码。

## 4. 方案总览

本方案采用“分层测试架构”：

1. `Contract Layer`：约束所有 `api-v1` 接口 envelope 与核心字段语义。
2. `Harness Layer`：统一 app/engine/workspace/tenant fixture。
3. `Conformance Layer`：统一模型供应商兼容性套件。
4. `E2E Flow Layer`：将页面测试抽象为可组合步骤（steps DSL）。
5. `CI Layer`：按快慢分层执行，PR 快回归、主干全链路。

## 5. 需求明细

### FR-1 契约优先（Contract-First）

1. 为 `api-v1` 每个路由组维护“最小稳定契约”。
2. 契约至少覆盖：HTTP 状态、`ok/data/error` envelope、关键字段存在性与类型。
3. 禁止无声明地删除已有字段；破坏性变更必须显式标注 deprecate 周期。

### FR-2 路由测试矩阵标准化

1. `models`：`parse/probe/add/set-active/delete`。
2. `debug`：`simulate/traces/detail/faults/presets/export/wi-explain`。
3. `chat`：sync + stream，含错误路径。
4. `assets`：cards/worldbooks/presets 上传、激活、启停。
5. `tenant`：隔离行为（workspace、state、proactive）。

### FR-3 统一测试脚手架（Harness）

1. 提供统一工厂：`makeTestEngine`、`makeTestApp`、`makeTenantRequest`、`withTmpWorkspace`。
2. 支持可控 mock：`fetch` stub、local provider server、time 控制。
3. 默认隔离：每个测试独立 workspace，避免状态污染。

### FR-4 供应商一致性测试（Conformance）

1. OpenAI-compatible 与 Anthropic-compatible 使用同一探测套件。
2. 测试项固定：模型发现、基础 completion/message 探测、错误路径、超时路径。
3. 新增 provider 时只需新增 adapter 与 provider fixture，不重写业务断言。

### FR-5 E2E 流程复用

1. 抽象通用步骤：导入资源、模型快速配置、分配 S1/S2、发送消息、触发 debug simulate。
2. E2E 断言优先验证“用户可见状态”与“trace 详情语义”，避免依赖易抖动的瞬时排序。
3. tenant 场景下避免混用 `page.request` 与页面上下文造成歧义。

### FR-6 抗波动设计

1. 轮询断言必须匹配业务唯一键（如 `trace_id` 或特定 content），禁止仅依赖 `last=1`。
2. 失败必须产出足够信息：响应体、trace id、关键状态快照。
3. 对已知非关键外部依赖失败（如 import LLM 未启动）允许降级，但不可影响主断言。

### FR-7 CI 分层策略

1. `PR Required`：unit + contract + 关键 smoke（< 10 分钟）。
2. `Main/Nightly`：全量 e2e + conformance + 回归矩阵。
3. 失败标签标准化：`contract-break`、`behavior-regression`、`test-flaky`。

## 6. 技术设计与目录规划

### 6.1 后端目录

建议新增：

```text
src/testkit/
  app-factory.ts
  engine-factory.ts
  tenant-fixture.ts
  tmp-workspace.ts
  contract-runner.ts
  provider-mock.ts
```

### 6.2 dashboard 目录

建议新增：

```text
dashboard/e2e/helpers/
  api-client.ts
  tenant.ts
  flows.ts
  provider-mock.ts
```

### 6.3 契约案例组织

建议采用 table-driven：

```text
src/__tests__/contract/
  models.contract.test.ts
  debug.contract.test.ts
  chat.contract.test.ts
  assets.contract.test.ts
  tenant.contract.test.ts
```

## 7. 里程碑计划

### P0（已完成，基线建立）

1. `api-v1` 补齐 `models/parse` 与 `models/probe`。
2. `debug/faults/traces/export` 契约测试补齐。
3. dashboard 加入“非前端 route mock 的 parse/probe E2E”并通过。
4. 修复 `debug/simulate` 返回契约回归导致的前端崩溃。

### P1（本 PRD 第一阶段）

1. 落地 `src/testkit` 基础工厂。
2. 把现有 `api-v1-routes.test.ts` 中可复用 setup 迁移到 testkit。
3. 抽出 contract runner，改为表驱动新增路由更省工。

验收：

1. 新增一个虚拟路由契约样例，接入时间 < 30 分钟。
2. 旧测试通过，且新增 testkit 本身有单测。

### P2（第二阶段）

1. dashboard E2E 提取 helpers/flows，去除重复步骤。
2. tenant-safe E2E 请求策略标准化。
3. conformance provider mock 固化为公共模块。

验收：

1. `smoke.spec.ts` 重复代码减少 30% 以上。
2. flaky 失败率（最近 30 次）低于 3%。

### P3（第三阶段）

1. CI 分层门禁接入与标签化失败输出。
2. 夜间回归矩阵（重点接口 + 关键流程）。
3. 变更准入规则文档化（接口字段策略 + 测试责任边界）。

验收：

1. PR 回归时长稳定在目标窗口。
2. 回归定位平均时间 < 10 分钟。

## 8. 验收标准（DoD）

1. 文档层：本 PRD 合并，相关目录结构与命名约定落地。
2. 代码层：P1 至少包含一个 testkit 工厂与一个迁移样例测试。
3. 质量层：`npm test` 与 `dashboard` 关键 smoke 通过。
4. 过程层：新增接口必须附带契约测试，不接受“仅手测”合并。

## 9. 风险与缓解

1. 风险：历史测试耦合深，迁移初期成本上升。  
缓解：分阶段迁移，不做一次性重构。

2. 风险：多租户链路导致测试请求上下文混乱。  
缓解：统一 tenant helper，禁止隐式默认租户断言。

3. 风险：外部模型服务不稳定影响 e2e。  
缓解：关键路径使用本地 mock provider；真实 provider 测试放 nightly。

## 10. 成功指标（4 周观察）

1. 新增路由从开发到具备契约测试的平均时长下降 40%。
2. 因接口回归导致的前端运行时错误下降 70%。
3. dashboard smoke 连续 30 次通过率 >= 97%。
4. 每次后端迭代修改测试文件数中位数下降 30%。

## 11. 当前实施建议（立即执行）

1. 先推进 P1：把 `api-v1` 测试 setup 抽成 `src/testkit`。
2. 再推进 P2：抽离 dashboard `e2e/helpers/flows.ts`。
3. 完成后追加 PRD v1.1，记录实测数据并调整 KPI。

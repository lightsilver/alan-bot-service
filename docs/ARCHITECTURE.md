# Alan Engine Architecture

更新时间: 2026-04-11

> 本文档受以下文档约束:
> - `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 1. 架构目标

当前架构同时服务两个目标:

1. 让 `Alan behavior engine` 作为共享私聊行为内核持续收敛
2. 让 `soulvai2` 作为对外主产品稳定提供服务

因此当前系统应被理解为:

```text
single app
-> scope + domain policy layer
-> product/runtime adapters
-> Alan behavior kernel
-> parallel systems
-> persistence + execution cache
```

这不是“多个平级引擎”的架构。
更准确地说，这是**单 kernel、多产品适配器**架构。

## 2. 顶层原则

按行为内核 spec，当前文档必须满足以下原则:

1. `Behavior Kernel V1` 是 kernel layer，不是全部产品
2. `character-compilation` 与 `public-life/plaza/public-profile` 是上游或并行系统
3. shared mechanism，isolated policy
4. runtime state 是行为真相切片
5. control-plane / observability / debug 是内核的正式契约，不是附属工具

### 2.1 OpenClaw Multi-Agent Orchestration Boundary

对于 2026-03-20 启动的 OpenClaw multi-agent control-plane upgrade，`Alan`
不是新的 orchestration control plane。

正式口径:

1. `cli-bridge` 是 OpenClaw multi-agent orchestration 的 single control plane
2. `Alan` 在该升级里是被编排的 workload / product surface，不维护第二份 workflow/task/executor 真相
3. `Alan` 文档只声明与 control-plane 的边界，不重复定义 `cli-bridge` 内部调度协议
4. board / cache / console 只能 materialize control-plane truth，不能发明旁路事实源

Phase 1 的文档目标不是给 `Alan` 新增编排 runtime，而是把以下边界写清楚:

- canonical agent coordination protocol 由 `cli-bridge` 定义和注入
- `Alan` 侧只消费被分配的任务上下文与结果契约
- 后续 Phase 2 到 Phase 4 才继续扩展 task lock、leased executor、operator board

Phase 1 的最低协议口径固定为:

- control-plane authority: `cli-bridge`
- protocol version: `openclaw.coordination.v1`
- canonical status vocabulary: `acknowledged`、`in_progress`、`blocked`、`done`、`failed`
- terminal result contract: `summary` 必填，`changed_files`、`artifacts`、`tests_run`、`risks`、`notes` 为标准可选字段

补充约束:

1. 任何 prompt block、hook message、human handoff text 都只能是 canonical coordination payload 的渲染视图
2. `Alan` 不能自行引入第二套 agent status vocabulary
3. `Alan` 产出的文件、artifact、风险说明只能作为 workflow task result payload 回流 `cli-bridge`

## 3. 顶层拓扑

当前只有一个 HTTP 服务:

```text
0.0.0.0:${ALAN_PORT:-7088}
```

补充:

- `7088` 是服务独立启动时的默认监听口径
- 与 `soulvai2` 本地联调栈配套时，常见对接端口是 `7090`

对外路由族:

- `/health`
- `/v1/messages`
- `/soulvai2/*`
- `/clawti/*`
- `/soulvai/*`
- `/api/v1/*`
- `/console/*`

没有第二个独立的 `internalApp`。

当前角色分工:

- `/soulvai2/*`: 主产品聊天 consumer
- `/clawti/*`: 兼容入口
- `/api/v1/*`: capability / control / debug surface；其中 proactive 目前仍是 `soulvai2` 服务端内部依赖的主实现面

## 4. 分层

### 4.1 Service Surface

职责:

- 暴露单 app HTTP 面
- 提供产品接口、ops 接口、debug 接口、console 静态资源

### 4.2 Scope and Domain Policy Layer

职责:

1. tenant / auth / request identity 解析
2. `workspace_key` 与 `character_id + user_id` scope 绑定
3. `domain_profile` 绑定
4. trigger/policy/capability 边界在语义执行前生效

这是当前文档最需要强调的一层。
按 spec，`domain_profile` 必须在 S1 / planner / S2 / hard-boundary enforcement 之前确定。

### 4.3 Product/Runtime Adapter Layer

这是当前实现类所在的层，不是顶层架构主语。

当前类:

#### `AlanEngine`

角色:

- Alan/local fallback host
- `/v1/messages` compatibility host
- 部分 ops/admin/debug fallback host

补充定位:

- `/v1/messages` 允许与主产品链在 prompt 装配细节上存在有限漂移
- merge 风险优先看 `/soulvai2/*` 与 `/api/v1/*` 主合同面
- 只有当 `/v1/messages` 漂移破坏 Anthropic-compatible JSON/SSE 基本合同、debug/operator 用法、或真实兼容调用方时，才应升级为 blocker

#### `AlanBotEngine`

角色:

- 当前 `soulvai2` / `clawti` 产品适配器类
- PG-backed chat/runtime/public-life/public-profile/plaza/goals/proactive/trace adapter
- `/api/v1/*` PG-scope 的主要实现宿主

补充:

- `ClawtiEngine` 仍保留为 legacy export name
- 文档主语统一按 `AlanBotEngine` 书写

#### `SoulvaiEngine`

角色:

- 旧 `soulvai` 兼容适配器类
- 直接 `workspace_key` 驱动的 legacy adapter

限制:

- 它不是当前主产品路径
- 它当前也不是完整的 kernel parity adapter

### 4.4 Alan Behavior Kernel

共享内核职责来自 spec:

- runtime state
- time sync
- event interpretation
- planner
- S2 execution
- delivery contract
- trace / debug / replay contract

对应代码主要分布在:

- `src/behavior/*`
- `src/coordinator/*`
- `src/server/behavior-kernel-*`

### 4.5 Parallel Systems

这些系统不等于 kernel 本体，但与其强耦合:

- `src/control-plane/*`
- `src/character-compilation/*`
- `src/public-life/*`
- `src/public-profile/*`

边界:

1. `control-plane/*` 提供 bootstrap truth 与 debug parity
2. `character-compilation/*` 是上游输入系统
3. `public-life/*` / `public-profile/*` / plaza 是并行行为投影系统

### 4.5.1 Character Card Generation Pipeline

`src/card-import/generator/` 是角色卡生成系统，属于上游输入系统的一部分。

它从自然语言角色描述文本，端到端生成完整的 `AlanCardV1`（Alan 原生角色包），包含:

- `identity_md` — 角色身份描述 (name + description + personality + scenario)
- `soul_md` — 行为指南 (说话风格、反应模式、触发器、关系阶段、禁忌)
- `impulse_md` — 初始内心独白
- `card_data` — 结构化角色数据 (system_prompt, mes_example, character_name, behavioral_engine)
- `wi_entries` — World Info 知识条目 (含 embedding 向量)
- `greetings` — 招呼语
- `card_data.behavior_profile` 与 canonical behavior WI（在 final export 阶段补齐）

生成 pipeline 包含 4 个 LLM 步骤:

1. **字段提取** (fatal) — 从自由文本提取结构化字段
2. **WI 生成** (non-fatal) — 生成 5-20 条知识条目
3. **招呼语生成** (non-fatal) — 生成开场白和对话示例
4. **SOUL 生成** (non-fatal) — 从原始文本生成行为指南和内心独白

HTTP 面:

- `POST /api/v1/cards/generate` — 接受 `text` 字符串输入；支持 `output: 'full'` 返回完整 final `AlanCardV1` JSON
- `POST /api/v1/cards/create` — 接受结构化角色字段；支持 `output: 'full'` 返回完整 final `AlanCardV1` JSON
- `GET /api/v1/cards/:id/export-alan` — 返回某个已保存 manifest 对应的 `.alan.json` draft artifact，可带 `include_embeddings=true`
- 详见 `docs/CARD-GENERATION-GUIDE.md`

与 PG 持久化层的关系:

- 生成产物可以直接落地到 `soulvai2.alan_profile` (identity, soul, card_data)、`soulvai2.alan_profile_locale` (多语言)、`soulvai2.alan_wi_entry` (WI 知识条目)（注：`soulvai2` 为生产 schema，由 `CLAWTI_PG_SCHEMA` 控制）
- 落地流程详见 `docs/CARD-GENERATION-GUIDE.md` §4
- `AlanCardV1` 是 runtime canonical package，不直接承担产品页面 projection；`soulvai2` 当前负责把 runtime package 投影成页面 draft 并做最终 app 表镜像
- 当前 canonical card 已经包含 behavior contract enrichment，因此产品壳不应再本地补同一组 behavior WI
- 当前产品壳已经开始把 `manifest_id` 当作 review/save handoff 句柄使用；retrieval contract 允许调用方在 submit 前重新取回同一张 canonical draft，而不是再跑一次生成
- 当前已确认的下一阶段 hardening 目标：
  - `cards/create` 不能长期低于 free-text `generate` 的 richness
  - create strict mode 下的 writer 失败应走 retry 或整单失败，不再接受 silent downgrade
  - 最终验收要看 `soulvai2` DB 导出 package 与离线 baseline 的对比，而不是只看 route 是否返回 201
  - embedding-enabled create 还要保证 WI 向量真正落进 `alan_wi_entry.embedding` 并被聊天 semantic scorer 使用

### 4.6 Side-Effect Policy Switch

`public-life bridge` 是否进入普通聊天链，不只由 entry mode 决定，还受一个显式开关控制:

- `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE`
- `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE`

默认语义:

- `canary + inherit` -> bridge 不跑
- `primary + inherit` -> bridge 可跑
- `canary + on` -> bridge 可跑
- `primary + off` -> bridge 不跑

### 4.7 soulvai2 Domain Bootstrap Truth

`soulvai2` 当前的 canonical domain source 是:

- `alan_profile.preset.runtime_domain_profile`

兼容 mirror 是:

- `vibe_agent.metadata.domain_profile`

读取顺序:

1. 显式请求输入
2. preset runtime domain
3. metadata mirror
4. reviewed 卡默认修复后的 `companion_safe`

发布前推荐 gate:

```bash
npm run verify:soulvai2:release-gate
npm run verify:soulvai2:private-state
npm run verify:soulvai2:dual-user-live-proof
```

补充:

- `verify:soulvai2:release-gate` 会把缺失 `alan_collective_snapshot` 视为 blocker
- 批量导入/修订角色卡、回填 locale profile、或修复/重建 collective snapshot 后，应重跑 gate
- 如果 gate 报 `collective snapshot missing`，先执行 `scripts/backfill-soulvai2-collective-snapshots.ts` 的 dry-run 与正式回填，再重跑 gate
- 2026-04-07 的双实例本地对照显示：`/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 在同一 mock upstream 下保持一致；`/v1/messages` 仅有 compatibility 面 prompt 细节漂移

- `response_locale` 已进入 `soulvai2` / `api-v1` 的 PG request metadata
- runtime static package materialization 当前优先读取 `alan_profile_locale(locale)` 与 `alan_wi_entry(locale)`；缺 localized row 时回退 source locale / `locale IS NULL`
- `migrations/004_soulvai2_alan_profile_locale.sql` 已把 `soulvai2.alan_profile_locale` 固化为 canonical localized profile table，并从 `alan_profile` 批量回填 source locale rows
- OpenAI-compatible S2 现已按 model family 选择 token 参数；`gpt-5*` / `o*` 走 `max_completion_tokens`
- Qwen-specific `enable_thinking` 不再发送给 GPT-5/o-series

## 5. Control-Plane Truth

按 spec，正式的 control-plane 对象链应为:

```text
PackageSourceRequest
-> ResolvedPackageSource
-> PolicyResolutionOutput
-> ActivationInputSource
-> RuntimeBootstrapSource
```

文档层面的要求:

1. runtime bootstrap 必须消费这条链
2. public-profile 真实路径应共享相同 package-source 与 policy semantics
3. control-plane debug 不能绕开这条链另造事实源
4. ad-hoc engine-side assembly 只能视为 transitional wiring

### 5.1 OpenClaw Control-Plane Boundary

在 OpenClaw multi-agent 升级语境下，上述 `Alan behavior kernel` control-plane
truth 与 `cli-bridge` orchestration truth 是两个不同层级:

```text
cli-bridge orchestration control plane
-> workflow / task / executor / protocol truth
-> dispatched workload context
-> Alan behavior kernel runtime truth
```

约束:

1. workflow、task、executor、status vocabulary、completion contract 的 canonical truth 属于 `cli-bridge`
2. `Alan` 不应新增 ad-hoc agent registry、task lock 文件或 sidecar workflow store
3. `Alan` 产生的 artifacts、summary、risk notes 只能作为 workflow task result 的 payload，被 control plane 吸收
4. `Alan` 文档如需讨论 OpenClaw 多 agent 行为，必须指向 `docs/plans/2026-03-20-openclaw-phase-1-agent-coordination-design.md`
5. board、console、cache、trace export 只能 materialize `cli-bridge` truth，不能补写另一份 ownership / status / executor registry
   与 `cli-bridge/docs/plans/2026-03-20-agent-coordination-protocol-design.md`

## 6. 存储与执行边界

### 6.1 行为真相

按 spec，`runtime_state` 是 behavior engine 的 canonical truth slice。

### 6.2 持久化真源

当前主产品路径将这份 truth 及相关行为数据持久化到 PG:

- chat history / sessions
- proactive-generated chat turns
- localized profile package source
- emotion / localized WI / structured memory
- runtime_state
- public_life
- goal config + user-scoped goal runtime
- proactive policy + user-scoped proactive runtime/messages
- unanswered proactive budget / backoff state
- proactive rich payload metadata
- collective snapshot / event log
- traces / metrics / faults
- config overrides（仅限非模型 runtime 参数；当前若持久化到 PG，只允许 `soulvai2.alan_config_overrides`）
- S1/S2 模型选择当前以 env + restart 为准；不再从 `internal/models.json` 或 `public/clawti` schema 恢复 runtime model registry

### 6.3 执行缓存

workspace 仍然是执行缓存，因为 pipeline / compiler / debug 仍依赖文件:

- `SOUL.md`
- `IDENTITY.md`
- `IMPULSE.md`
- `internal/card-data.json`
- `internal/models.json`
- `config.json`

`soulvai2` 私聊执行 lease、advisory lock 与 runtime workspace path 已下沉到
`(workspace_key, user_id, request)` 粒度，但这仍是执行隔离，不是新的持久化真源。

执行顺序:

```text
control-plane/bootstrap resolution
-> PG hydrate
-> workspace materialize
-> kernel execution
-> delivery / flush back to PG
```

因此当前系统不能宣称“纯 PG 内核”。

## 7. Observability Contract

按 spec，Alan behavior engine 必须是 glass-box runtime。

最低要求:

1. every meaningful run 产出结构化 trace
2. trace 至少覆盖 `t0_state` 到 `t8_final_state`
3. trace 必须记录 rule/policy path、fallback、rollback、delivery success 与 state delta
4. synthetic/replay/debug 路径不得污染真实生产分析面

这意味着 debug/trace/control-plane 不是可选 ops 附件，而是架构层正式组成。

## 8. 术语边界

### 8.1 `workspace`

运行时概念:

- Alan tenant workspace
- Clawti/Soulvai materialized workspace
- pipeline/compiler/debug 读写目录

### 8.2 `worktree`

Git 概念:

- 代码检出目录
- 用于隔离分支、合并演练、并行开发

两者不是一个东西。

### 8.3 `internal`

当前只表示 workspace 下的目录命名，不表示第二个 HTTP 服务面。

## 9. 当前架构判断

### 9.1 已经成立的部分

1. 单 app / 单 listener 已成立
2. `soulvai2` 已是当前主产品路径
3. `AlanBotEngine` 已是当前最主要的 PG 产品适配器类
4. behavior-kernel `kernel_entry` 已进入产品路径审计面
5. control-plane debug 与 public-profile parity 已有正式对象基础
6. `soulvai2` 主链 private/shared/collective state 已显式拆分
7. fault state / structured memory / goals / proactive runtime 已切到 `(workspace_key, user_id)`
8. collective snapshot / event log 已从 private chat state 中独立出来
9. `soulvai2` 主链执行隔离已下沉到 `(workspace_key, user_id, request)`
10. `soulvai2.alan_profile_locale` 已作为 canonical localized profile source 建表并完成 source locale 回填
11. successful proactive send 现在会同步进入 chat history / sessions 持久化
12. proactive image-sharing reply 已具备结构化 `richPayload` 投影，不必再由 caller 从正文二次解析
13. 当前存在两条运行时路径，由 `ALAN_BEHAVIOR_KERNEL_ENTRY_MODE` 控制：
    - `primary` → `entry_mode="full"`：legacy Pipeline.run 为主回复路径。不运行 planner、不生成结构化 S2 blueprint、不执行 spec 对齐的 kernel state lifecycle。但在 `public_life_side_effects_allowed=true` 时，仍通过 public-life bridge 进行部分回复后状态更新。
    - `canary` → `entry_mode="limited"`：在 legacy Pipeline.run 之上叠加完整的 limited kernel：event processor → time sync → planner → limited S2 → state settlement → public life bridge。这条路径与行为引擎 spec 对齐度最高。
    - 当前 repo-shipped `.env.local` / `.env.server` 设为 `primary`。
14. full-path prompt assembler 可选接收 `behaviorRuntimeContext` L3 section（经 `event.metadata.__behavior_runtime_context` 流转），受 `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` 门控。PG adapter（`clawti-engine.ts`）和非 PG host（`engine.ts`）都具备构建该上下文的能力。`TraceStageEnvelope` 对应增加可选的 `full_path_evidence` 快照字段。
15. 对 `soulvai2` 登录态产品聊天，当前真正承接这条链的是 PG-backed `AlanBotEngine`（legacy export name: `ClawtiEngine`），不是旧的非 PG host。
16. `installed_skills` 和 `active_scenario` 通过 `request_behavior_overlay` 透传，当前既保留在 trace evidence 中，也可进入 `behaviorRuntimeContext` 的条件式 prose 输出；但它们仍不是独立的 planner / delivery mode 执行分支输入。
17. full-path formatter 还可消费部分 `temporal_context` 提示（`awaiting_reply_from`、`interaction_momentum`）以及 `cognitive_modifiers` / `domain_extensions.creator_adult` 的摘要——这些均为门控后的条件式输出，不是无条件注入。
18. 当前新增了 `ALAN_EXPLICIT_SEGMENT_CONTRACT`：
    - `false`：`Pipeline.run()` 不产出 canonical `display_segments`，route / engine 继续以 parser fallback 为主
    - `true`：`Pipeline.run()` 在 Alan-owned canonical projection point 直接设置 `ActionList.display_segments`
    - 当前 `explicit` 的真实含义不是“后端再猜一次 reply”，而是“源头 reply 用 `**...**` 显式标记 narration beat，未标记文本默认 dialogue，然后由 Alan runtime 解码成结构化 segments”
19. `ActionList.display_segments` 与旧的 `ActionList.segments` 不是同一层概念：
    - `segments`：delay-based delivery segments
    - `display_segments`：`narration | dialogue | image` 的 canonical display contract
20. `/soulvai2/chat`、`/clawti/chat`、`/api/v1/chat/messages` 当前都优先消费 `ActionList.display_segments`；缺失时才回退到 `parseDisplaySegments(reply)`。
    - parser 当前只保留有限兼容职责：解显式 `**...**` narration marker、quoted dialogue、image markdown 和 legacy single-asterisk normalization
    - parser 不再把首个 narration marker 之前的 plain text 默认猜成 narration
21. `/soulvai2/chat/stream`、`/clawti/chat/stream`、`/api/v1/chat/messages/stream` 在 gate 开启且 explicit segments 存在时，会在原有 text SSE 事件之外追加一个 post-completion `segments_complete` 事件；gate 关闭时不发送该事件。
22. `full_path_evidence` 当前除了 request/runtime/prompt 上下文外，还记录 `delivery_projection`，至少包含：
    - `segment_source`：`explicit | parser_fallback`
    - `display_segments`
23. alan-bot-service 侧的 full-path behavior context 与 explicit segment contract 变更都保持向后兼容，可先于 soulvai2 侧部署。

### 9.2 仍未完全收敛的部分

1. `domain_profile` 现在已是主要产品路径的一等输入：`/soulvai2/*`（PG-scope）、`/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 均已支持显式 `domain_profile` 传入，`companion_safe` 仅作为最终 fallback
2. 仍有部分 admin helper 和 legacy adapter 路径未完全收敛到统一 domain resolver
3. `AlanEngine` 仍承担部分 fallback/admin/debug 宿主职责
4. `SoulvaiEngine` 仍是 reduced-contract legacy adapter，不是完整 parity path
5. 不是每条 `/api/v1/*` / admin helper 都已收敛到统一 product adapter
6. 未 review 的旧卡仍可能缺少 canonical `runtime_domain_profile`，因此 fallback/repair 逻辑还不能完全移除
7. localized static materialization 已可运行，但 localized profile 的公开 authoring/admin contract 还没有正式收口
8. explicit segment contract 现已进入主链，但 parser fallback 仍然保留为兼容层；它还没有被完全移除
   - 当前推荐方向是继续强化“模型/源头显式 marker -> runtime decode -> structured segments”这条主链，而不是重新扩张 parser 的启发式猜测范围
9. `cognitive_modifiers` 与 `domain_extensions` 当前已进入门控后的 `behaviorRuntimeContext` 条件式输出；它们不是 planner 的一等结构化输入，但在 full-path prompt prose 中已可见

## 10. 主文档集合

当前长期主文档应维持为:

- `docs/debug/specs/alan-behavior-engine-dev-spec.md`
- `docs/INTEGRATION-GUIDE.md`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT-PLAN.md`
- `docs/API-REFERENCE.md`

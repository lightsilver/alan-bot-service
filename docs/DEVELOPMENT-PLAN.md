# Alan Engine Development Plan

更新时间: 2026-04-11

> 本文档受以下文档约束:
> - `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 1. 当前目标

当前计划不是单独推进某一条线，而是同时完成两件事:

1. 让 `Alan behavior engine` 更完整地收敛到 spec
2. 让 `soulvai2` 主产品路径真正服从同一套 kernel contract

最终目标不是“能跑就行”，而是:

```text
single product path
-> explicit domain policy
-> shared bootstrap truth
-> shared trace contract
-> controlled fallback surface
```

补充约束:

对于 OpenClaw multi-agent control-plane upgrade，`Alan` 的开发计划还必须服从一个更高层级前提:

```text
cli-bridge single control plane
-> canonical agent coordination protocol
-> phase-based delivery
-> Alan / bots / humans consume the same orchestration contract
```

这意味着 `Alan` 文档可以定义 workload 边界，但不能自建第二套 workflow/task/executor 真相。

## 1.1 当前冻结口径

- `/soulvai2/*` 是当前主产品聊天 consumer
- `/clawti/*` 只保留兼容角色
- `/api/v1/proactive/*` 是当前 `soulvai2` 服务端内部依赖的 user-scoped 能力面
- `7088` 表示服务独立启动默认监听；`7090` 表示与 `soulvai2` 本地联调栈对接时的常见 backend 端口
- `display_segments` 当前默认服从源头显式 marker contract：
  - narration / action beat 由 S2 reply 中的 `**...**` 显式声明
  - 未标记文本默认按 dialogue 处理
  - parser 只允许做有限 bugfix 和兼容解码，不再扩张为重启发式分类层

## 2. 已完成基线

### 2.1 服务面

已完成:

1. `soulvai2` 路由上线
2. 单 app / 单 listener
3. `/api/v1/*` 与 `/console/*` 同端口
4. 代理、healthcheck、部署脚本从 `7089/internal` 收口到单 app
5. `POST /api/v1/cards/generate` 支持 `output: 'full'` 返回完整 final `AlanCardV1` JSON（含 identity_md, soul_md, card_data, wi_entries, greetings, draft_fields）
6. `POST /api/v1/cards/create` 支持 `output: 'full'` 返回完整 final `AlanCardV1` runtime package，供 `soulvai2` detailed/import/final submit 复用
7. `generateAlanCard().card` 当前已和 `exportAlanCard(workspace)` 收口到同一份 canonical card

### 2.2 持久化与产品路径

已完成:

1. config overrides PG 化
2. model registry PG 化
3. chat sessions / history PG 路径补齐
4. runtime_state PG 化
5. public_life PG 化
6. public_profile / plaza PG 读路径
7. traces / metrics / faults PG 读写
8. goals / proactive 的 PG-scope API 与状态读写
9. `soulvai2` 主链 private/shared/collective state 已显式拆分
10. `fault state` / structured memory / goals / proactive runtime 已切到 `(workspace_key, user_id)`
11. collective snapshot / event log 已独立于 private chat state
12. 执行 lease、advisory lock、runtime workspace path 已下沉到 `(workspace_key, user_id, request)`
13. user-scoped proactive delivery 已经恢复到 `/api/v1/proactive/*` PG-scope 路径
14. `soulvai2.alan_profile_locale` 已通过 migration 建表，并从 `alan_profile` 回填 source locale rows
15. successful proactive send 已同步持久化到 PG chat sessions / history
16. proactive runtime 已具备未回复预算 / backoff 状态，并支持 `guest_light` bootstrap bypass
17. proactive 图片分享消息已可下发结构化 `richPayload`

### 2.3 验证

已完成:

1. `public-life` SQLite / PG conformance fixture tests
2. restart persistence drill
3. `soulvai2` / `clawti` / `soulvai` / `api-v1` 合同回归
4. `kernel_entry` 在 `AlanBotEngine` / `SoulvaiEngine` 上的审计回归
5. `soulvai2` 主路径支持显式 `domain_profile`
6. 最近 reviewed 14 张活跃 `soulvai2` 角色卡已批量初始化为 `companion_safe`
7. `public-life` side-effect policy 已从只看 entry mode 提升为显式可配置
8. private-state backfill / cutover / release-gate 校验链路已补齐
9. `api-v1` proactive user fallback 与 user-scoped delivery 回归已补齐
10. locale profile schema migration 已恢复 `soulvai2` release gate，并固定了 profile materialization 的建表前提
11. GPT-5.4 / OpenAI-compatible S2 token 参数兼容已补齐，流式路径不再发送不兼容的 `enable_thinking`
12. dual-user live proof 已覆盖 chat/history/fault/emotion/behavior/goals/proactive/memory 与 restart persistence
13. 已完成 `main` vs feature-branch 的双实例本地对照；`/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 在同一 mock upstream 下 `13/13` 完全一致，`/v1/messages` 仅存在兼容面 prompt 细节漂移

## 3. 当前状态判断

### 3.1 已经不是 blocker 的部分

以下已经可用于联调和上线:

1. `soulvai2` 主聊天面
2. `/api/v1/*` 的 PG-scope profile/plaza/debug/goals/proactive
3. 单 app 部署
4. restart persistence 演练
5. `soulvai2` 主链 private/shared/collective 状态边界
6. `soulvai2` 私聊路径的 `(workspace_key, user_id)` 持久化隔离
7. `soulvai2` 主链的 `(workspace, user)` 执行隔离
8. `/api/v1/proactive/messages|status|read|mute|evaluate|check` 的 user-scoped 队列与投递
9. `response_locale` 驱动的 locale-aware static profile / WI materialization
10. proactive 未回复预算 / backoff 与 `guest_light` bootstrap override
11. proactive structured share payload (`richPayload`) contract

### 3.2 仍未完全收敛的部分

当前主要差距不是“服务能不能响应”，而是“主产品路径是否被 spec 完整约束”。

最主要缺口:

1. `domain_profile` 已进入 `soulvai2` 主路径，但 `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 还没有成为同级别的一等输入
2. `Domain Policy Layer` 还没有在每条产品路径里被显式表达出来
3. trace contract 还没有按 spec 的最低层级被统一文档化和逐路径验收
4. bootstrap/control-plane truth 还存在 adapter-specific wiring
5. `AlanEngine` 仍承担部分生产 fallback/admin/debug 宿主职责

补充现状:

1. `soulvai2` 现已支持显式 `domain_profile`，并把 `effective_domain_profile` 返回给调用方
2. 未显式提供时，当前实现会先读取 `alan_profile.preset.runtime_domain_profile`
3. `vibe_agent.metadata.domain_profile` 现在只作为兼容 mirror 使用
4. reviewed 最新 14 张活跃 `soulvai2` 角色卡已具备显式 `companion_safe` 绑定
5. 未 review 的旧卡仍可能缺少显式 domain 字段
6. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 当前仍写死 `companion_safe`
7. public-life bridge 已进入允许 side effects 的普通聊天链，并会进入 trace/observability
8. `ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE` 已可独立覆盖 canary/primary 的默认 side-effect 语义
9. release gate 已收敛为:

```bash
npm run verify:soulvai2:release-gate
```

10. private-state cutover 还新增独立验证:

```bash
npm run verify:soulvai2:private-state
```

11. `soulvai2` 主链现在默认要求 private/shared/collective 边界显式可审计
12. `soulvai2` 私聊执行隔离已下沉到 `(workspace, user)`
13. proactive queue/runtime/messages 已对齐 user scope，并恢复了 API v1 投递链路
14. `response_locale` 已进入 `/soulvai2/*`、`/api/v1/chat/*`、`/api/v1/debug/simulate`、`/api/v1/proactive/*` 的 PG request metadata
15. static profile materialization 当前优先读取 `alan_profile_locale(locale)`，缺 localized row 时退回 source locale，再退回 legacy `alan_profile`
16. repo 已补 `migrations/004_soulvai2_alan_profile_locale.sql`，release gate 不再依赖缺失表的隐式容错

### 3.3 当前项目风险

1. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream`、`/api/v1/debug/simulate` 仍硬编码 `companion_safe`，会让 product path 与 PG-scope debug path 的 domain 语义继续分叉
2. runtime 仍依赖临时 workspace materialization，意味着 I/O、文件写入失败和并发清理仍会直接影响主链稳定性
3. `AlanEngine` fallback/admin/debug 路径还挂在同一个对外服务面上，边界继续漂移会增加回归与文档失真的风险
4. 未 review 的旧卡仍可能缺少 canonical domain 字段，repair/fallback 逻辑还不能完全下线
5. collective snapshot 当前是 bounded projection；如果 snapshot 刷新策略或事件摘要约束失效，容易出现集体态漂移或泄漏风险
6. `response_locale` 现在依赖 `alan_profile_locale` 与 `alan_wi_entry.locale` 的内容一致性；localized row 缺失或漂移时会回退 source locale，容易造成语言层面的非预期降级

## 4. 剩余计划

### OpenClaw Multi-Agent Upgrade Overlay

以下 overlay 只覆盖 OpenClaw orchestration 升级，不替代上面的 Alan kernel 收敛计划。

#### Phase 1: Agent Coordination Protocol

优先级: P0

目标:

把所有新编排任务统一收敛到同一个 coordination contract，上游 authority 固定为 `cli-bridge`。

必须完成:

1. `cli-bridge` 被文档化为 OpenClaw 的 single control plane
2. canonical agent coordination protocol 被固定为 Phase 1 的首个可运行增量
3. dispatch-time protocol injection 同时覆盖 CLI、bot、human-supervised executor 的公共语义
4. structured completion payload 统一包含 summary、changed files、artifacts、tests run、risk notes
5. 协议版本固定为 `openclaw.coordination.v1`
6. prompt / hook / human handoff 文本都只能从 canonical coordination payload 派生，不能各自演化

验收:

1. 所有新 orchestrated tasks 都能拿到同一份 protocol context
2. agent status vocabulary 至少统一 `acknowledged`、`in_progress`、`blocked`、`done`、`failed`
3. `Alan`、bots、human executor 的结果可以被 control plane 以同一 contract 消费
4. `Alan` 侧不新增第二份 workflow/task/executor registry 或 protocol 文档真相
5. Phase 1 verification notes 能明确区分 verified behavior、deferred work、residual risk

#### Phase 2: Task Lock And Stale Recovery

目标:

把 task ownership、lock metadata、stale recovery 从隐式约定提升为 control-plane contract。

必须完成:

1. `cli-bridge` 的 `wf_tasks` 显式持久化 `locked_by`、`lock_session_id`、`locked_at`
2. `POST /wf/:id/dispatch` 在返回成功前获取 active ownership lock，并拒绝覆盖 healthy owner
3. 增加显式 unlock / stale recovery 路径，而不是靠人工约定改 task status
4. stale recovery 必须复用显式 session / heartbeat / executor liveness 信号，不能靠进程名猜测
5. terminal completion / failure 必须清理 active lock，并留下可审计事件

验收:

1. dispatch 后 task 能看到 owner、session handle、lock timestamp
2. healthy active owner 会阻止 operator unlock 和 stale recovery
3. stale lock 只会在 owner 失活且超过阈值时被回收
4. workflow events 能区分 `task_lock_acquired`、`task_unlock_denied`、`task_unlocked`、`task_lock_recovered`
5. Phase 2 不接管 leased executor worktree lifecycle，也不引入 board truth

#### Phase 3: Leased Coding Executors

优先级: P1 (depends on Phase 2)

目标:

让 burst coding capacity 与 worktree isolation 成为 `cli-bridge` 管控下的正式能力，而不是人工约定。

必须完成:

1. worktree provisioning (`git worktree add`) 绑定到 leased executor 生命周期
2. worktree metadata (`worktree_path`, `worktree_branch`, `worktree_created_at`) 持久化到 executor config
3. capacity-aware dispatch routing: idle executor 优先复用 → 容量内自动 spawn → 容量满拒绝
4. `max_leased_executors` 容量上限 (默认 4, env var 配置)
5. checkpoint before cleanup: `git stash` 或 `git add + commit` 在 worktree 移除前执行
6. `cleanupExecutor()` 扩展为先 checkpoint + remove worktree 再删 executor
7. `GET /wf/executors/liveness` endpoint 暴露 session/worktree/lease 健康状态
8. 安全边界: `isManagedLeasedExecutor()` 守门不变, 永远不碰 unmanaged session

验收:

1. coding task dispatch 后 executor 拥有独立 worktree
2. 所有 executor busy 且容量未满时自动 spawn 新 executor
3. workflow 完成或 lease TTL 到期时 worktree 被 checkpoint 并移除
4. liveness endpoint 返回 session_alive, worktree_exists, lease_expired, capacity
5. cleanup 永远不触碰 unmanaged session 或非 control-plane 创建的 worktree
6. spawn 失败时 rollback 不留孤立 executor 或 worktree

计划文档: `docs/plans/2026-03-20-openclaw-phase-3-worktree-executors.md`

#### Phase 4: Operator Board

优先级: P2 (depends on Phase 3)

目标:

给人类一个 materialized supervision surface，但不引入第二套 orchestration truth。

必须完成:

1. `GET /wf/board-state` 聚合 endpoint: 一次请求返回 workflows + executors + tasks + events + stale indicators
2. `GET /board` 提供静态 HTML/JS/CSS board (vanilla JS, 无框架依赖)
3. board 从 control-plane GET endpoints 读取, 不创建独立状态
4. polling-based 自动刷新 (默认 5s, 可配置, tab hidden 时暂停)
5. 五个面板: workflow overview, executor fleet, task board, event feed, intervention panel
6. intervention actions 通过现有 POST endpoints 执行: mark blocked, unlock, recover stale, retry, reassign
7. operator actions 通过 `actor: "operator"` 字段在 event log 中可区分
8. 目录遍历防护: 拒绝含 `..` 的路径

验收:

1. 浏览器打开 `http://localhost:9090/board` 能看到所有面板
2. workflow/executor/task/lock 状态与 control-plane truth 一致
3. persistent vs leased executor 一目了然
4. stale lock 有脉动橙色边框指示
5. intervention 操作产生的 event 在 feed 中即时可见
6. board 进程死亡不丢失任何状态 (纯 read projection)

计划文档: `docs/plans/2026-03-20-openclaw-phase-4-operator-console.md`

#### Cross-Phase Dependencies

```
Phase 1 (Protocol) ─→ Phase 2 (Locks) ─→ Phase 3 (Worktrees) ─→ Phase 4 (Board)
```

- Phase 2 requires Phase 1: lock semantics build on the coordination protocol and structured payloads
- Phase 3 requires Phase 2: worktree executors reuse lock acquisition, stale recovery, and liveness signals
- Phase 4 requires Phase 3: board displays worktree metadata, liveness state, and capacity info

#### Orchestration Execution Guidance

| Phase | Parallelism | Workers | Review Gate |
| --- | --- | --- | --- |
| Phase 1 | Sequential (protocol → tests → impl → verification) | 1 Codex worker | Human review after verification notes |
| Phase 2 | Partial parallel (store + router can start together, then tests) | 2 Codex workers | Human review after E2E test pass |
| Phase 3 | Partial parallel (lifecycle + router, then integration tests) | 2 Codex workers | Human review after worktree E2E |
| Phase 4 | Parallel (board-state endpoint ∥ static board UI, then integration) | 2 Codex workers + browser verification | Human review after browser demo |

### Phase 0: Documentation Constraint Pack

优先级: P0

目标:

把主文档从“实现描述”收敛到“spec 约束描述”。

必须完成:

1. 四份主文档全部改成单 kernel、多产品适配器口径
2. 明确 `domain_profile` 是一等架构输入
3. 明确 `RuntimeBootstrapSource` 是共享 bootstrap truth
4. 明确 trace/glass-box contract 是内核正式约束

输出:

1. `docs/INTEGRATION-GUIDE.md`
2. `docs/ARCHITECTURE.md`
3. `docs/DEVELOPMENT-PLAN.md`
4. `docs/API-REFERENCE.md`
5. 后续实现 skills 约束包

### Phase 1: Domain Policy First-Class Input

优先级: P0

目标:

让 `domain_profile` 在产品主路径和 PG-scope 主路径上成为真正的一等输入。

必须完成:

1. `/soulvai2` 主聊天路径继续保留显式输入与 canonical metadata 绑定，不再把 fallback/repair 写成默认契约
2. `/api/v1/chat/messages`、`/api/v1/chat/messages/stream` 与 PG-scope simulate path 不再硬编码 `companion_safe`
3. 任何产品路径都不得从用户文本推断 domain
4. domain binding 的来源优先级必须固定、可调试，并在产品/API 返回里可见

验收:

1. 产品路径能说明 effective domain 从何而来
2. debug/control-plane 路径能展示相同的 runtime domain
3. 回归测试覆盖不同 domain profile

### Phase 2: Product Path / Kernel Contract Convergence

优先级: P0

目标:

让 `soulvai2` 主路径与 `Alan behavior kernel` 的 admission / audit / side-effect contract 真正统一。

必须完成:

1. 继续收敛 `AlanBotEngine.run()` 与 `AlanEngine.run()` 的 admission 语义
2. `kernel_entry`、trace、debug/export 的 contract 一致
3. reduced/limited/full entry 的行为差异是清晰可审计的
4. `SoulvaiEngine` 明确为 reduced-contract legacy path，或继续补齐 parity

### Phase 3: Control-Plane and Bootstrap Parity

优先级: P0

目标:

让产品路径、runtime debug、public-profile debug 共享同一套 bootstrap truth。

必须完成:

1. `PackageSourceRequest -> ResolvedPackageSource -> PolicyResolutionOutput -> ActivationInputSource -> RuntimeBootstrapSource` 作为统一对象链
2. runtime bootstrap 与 public-profile bootstrap 使用同一套 package-source / policy semantics
3. compare/debug 路径不再依赖路径特化的 ad-hoc assembly

### Phase 4: Trace and Observability Parity

优先级: P0

目标:

让产品路径真正满足 glass-box runtime 要求。

必须完成:

1. 明确 trace 的最低层级覆盖 `t0_state` 到 `t8_final_state`
2. policy path、fallback、rollback、delivery outcome、state delta 有统一输出语义
3. synthetic/debug/replay 数据不污染真实生产分析面
4. `/api/v1/debug/*` 与 trace/export 文档和实现保持一致

### Phase 5: Reduce AlanEngine Production Fallback

优先级: P1

目标:

把 `AlanEngine` 从“生产 fallback 宿主”逐步降成“kernel harness + local mode host”。

重点排查:

1. cards / presets / worldbooks 管理
2. custom-emotions
3. memory-extraction admin
4. remaining debug/admin helpers
5. compatibility-only `/v1/messages` host path 的最终定位

当前结论:

1. `/v1/messages` 继续保留为 compatibility host path / 本地 operator-debug 入口
2. 它不再作为主产品 merge gate 的优先判断面
3. merge 风险优先看 `/soulvai2/*` 与 `/api/v1/*` 主合同面
4. 只有当 `/v1/messages` 漂移破坏 Anthropic-compatible JSON/SSE 基本合同、debug/operator 用法、或真实兼容调用方时，才把它升级为 blocker

### Phase 6: Final Ownership Cleanup

优先级: P2

目标:

明确哪些能力永久属于:

1. shared kernel
2. product/runtime adapter
3. local-only ops/admin
4. legacy compatibility path

避免继续模糊边界。

## 5. 代码整改方向

### 5.1 产品路径

整改方向:

1. 让 `soulvai2` 成为真正的 spec-constrained product shell
2. 把 domain policy、trace、bootstrap 这 3 条显式放到主路径
3. 不再让类名掩盖架构边界

### 5.2 共享内核

整改方向:

1. 继续把 adapter-specific wiring 向 shared kernel contract 收敛
2. 收紧 runtime/public-profile/control-plane 的 bootstrap truth
3. 收紧 side-effect policy 与 trace contract

### 5.3 运维与文档

整改方向:

1. 所有主文档只保留 spec-constrained 叙述
2. 旧阶段文档继续只保留在 git history
3. 发布前检查包含文档、测试、drill 和 smoke

## 6. 当前验收口径

### 6.1 文档验收

四份主文档必须同时满足:

1. 不再把 `AlanBotEngine` / `SoulvaiEngine` 写成与 Alan 平级的架构引擎
2. 明确 `domain_profile` 是 first-class input
3. 明确 control-plane/bootstrap 对象链
4. 明确 glass-box trace contract

### 6.2 自动化验证

至少保持以下命令通过:

```bash
npm run typecheck
npm run verify:soulvai2:private-state
npm run test:contract
npx vitest run \
  src/server/routes/__tests__/soulvai2.test.ts \
  src/server/routes/__tests__/clawti.test.ts \
  src/server/routes/__tests__/soulvai.test.ts \
  src/storage/pg/__tests__/clawti-pool.test.ts \
  src/storage/pg/__tests__/public-life-pg-store.conformance.test.ts \
  src/public-life/__tests__/sqlite-store.conformance.test.ts \
  src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts \
  src/storage/pg/__tests__/soulvai-engine-kernel-entry.test.ts
npm run verify:soulvai2:release-gate
```

collective snapshot 运行规则:

1. `verify:soulvai2:release-gate` 报 `collective snapshot missing` 时，先回填再重跑 gate
2. 以下情况后必须重跑 gate:
   - 批量导入/修订角色卡
   - `alan_profile` / `alan_profile_locale` 的回填或迁移
   - `alan_collective_snapshot` 的清理、回档、迁移、修复
3. 推荐修复顺序:

```bash
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --dry-run --latest=14
node --import tsx scripts/backfill-soulvai2-collective-snapshots.ts --latest=14
npm run verify:soulvai2:release-gate
```

### 6.3 上线前 smoke

至少检查:

1. `GET /health`
2. `GET /soulvai2/health`
3. `POST /soulvai2/chat`
4. `POST /soulvai2/chat/stream`
5. `GET /api/v1/health`
6. `GET /api/v1/debug/export` with PG scope
7. `./deploy/healthcheck.sh`

### 6.4 restart persistence drill

上线前应保留这条演练能力:

```bash
npm run drill:restart-persistence
```

## 7. 后续实现 skills 约束包

文档整改完成后，应沉淀为以下实现约束 skills:

1. `alan-kernel-boundary`
2. `domain-policy-first`
3. `control-plane-bootstrap-parity`
4. `alan-trace-contract`
5. `chat-test-code-read`

这些 skill 的作用不是替代 spec，而是把 repo 当前的实现约束压缩成后续改代码时可直接调用的操作规则。

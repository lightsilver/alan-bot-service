# Alan Engine Architecture

更新时间: 2026-03-10

> 吸收并替代:
> - `docs/plans/2026-03-05-debug-console-v2-design.md` 中仍有效的架构约束
> - 若干旧的双端口 / internal 服务面描述

## 1. 架构目标

当前架构同时服务两个目标:

1. 完整推进 `alan-behavior-engine` 作为私聊行为内核
2. 对外稳定提供 `soulvai2` 产品服务

因此当前系统不是“单 engine 架构”，而是:

```text
single app
-> route/scope layer
-> engine adapters
-> shared kernel + parallel subsystems
```

最高约束文档:

- `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## 2. 顶层拓扑

当前只有一个 HTTP 服务:

```text
0.0.0.0:${ALAN_PORT:-7088}
```

路由族:

- `/health`
- `/v1/messages`
- `/soulvai2/*`
- `/clawti/*`
- `/soulvai/*`
- `/api/v1/*`
- `/console/*`

没有第二个独立的 `internalApp`。

## 3. 分层

### 3.1 Service Surface

对外可见的只有单 app 路由面。

### 3.2 Route and Scope Layer

职责:

- tenant middleware
- service-key auth
- PG scope resolution
- workspace key resolution
- MessageInbox merge

关键文件:

- `src/server/app.ts`
- `src/server/middleware/service-key-auth.ts`
- `src/server/routes/api-v1.ts`
- `src/server/routes/shared/pg-chat-routes.ts`

### 3.3 Engine Adapter Layer

当前有 3 个 adapter:

#### `AlanEngine`

职责:

- tenant-scoped Alan fallback engine
- Anthropic compatibility 路径宿主
- 部分 admin/debug/helper 的 fallback 宿主
- 本地开发和无 PG 模式底座

#### `ClawtiEngine`

职责:

- `soulvai2` / `clawti` 主产品聊天路径
- PG-backed runtime/public-life/profile/plaza/chat/metrics/traces/faults
- `/api/v1/*` 显式 PG scope 的主执行器
- 当前产品路径上最重要的 behavior-kernel 适配器

#### `SoulvaiEngine`

职责:

- 旧 `soulvai` 兼容路径
- 直接 `workspace_key` 驱动的 PG 执行

不是当前主产品路径。

### 3.4 Shared Kernel and Parallel Systems

当前内核和并行子系统主要分布在:

- `src/behavior/*`
- `src/control-plane/*`
- `src/coordinator/*`
- `src/public-life/*`
- `src/public-profile/*`
- `src/character-compilation/*`

这里最重要的边界是:

1. `behavior/*` 是私聊行为内核
2. `character-compilation/*` 是上游输入系统
3. `public-life/*` / `public-profile/*` / `plaza` 是并行系统，不是 kernel 附件

## 4. 存储架构

### 4.1 真源

当前主产品路径的真源是 PG:

- vibe conversation / vibe message
- emotion / WI / structured memory
- runtime_state
- public_life
- goals / proactive
- traces / metrics / faults
- config overrides / model registry

### 4.2 执行缓存

workspace 仍然是必须存在的执行缓存，因为 pipeline / compiler / debug 工具还依赖文件:

- `SOUL.md`
- `IDENTITY.md`
- `IMPULSE.md`
- `internal/card-data.json`
- `internal/models.json`
- `config.json`

正确流程:

```text
PG hydrate
-> workspace materialize
-> kernel / pipeline execution
-> flush back to PG
```

### 4.3 Alan fallback 与 PG scope 并存

当前系统还不是“完全无文件 fallback”。

真实状态是:

1. PG scope 已覆盖产品主路径和大量 `/api/v1/*`
2. Alan fallback 仍保留在未 PG 化或仅本地/ops 有意义的路径上

## 5. 术语边界

### 5.1 `workspace`

在这个项目里，`workspace` 是运行时概念:

- Alan tenant workspace
- Clawti/Soulvai materialized workspace
- compiler/pipeline 读写目录

### 5.2 `worktree`

`worktree` 是 Git 概念:

- 代码检出目录
- 用于隔离分支、合并演练、并行开发

两者不是一个东西。

### 5.3 `internal`

当前 `internal` 只表示 workspace 下的目录命名，不表示第二个 HTTP 服务面。

## 6. 当前关键架构判断

### 6.1 已经成立的部分

1. 单 app / 单 listener 已成立
2. `soulvai2` 已是主产品路径
3. `ClawtiEngine` 已是最重要的 PG product adapter
4. `Behavior Kernel V1` 已进入产品路径审计面

### 6.2 仍未完全收敛的部分

1. `AlanEngine` 仍承担部分 fallback 路由
2. 仍存在 workspace 级文件语义，不能宣称“纯 PG 内核”
3. 不是每一条 ops/admin 路径都已收敛到 shared kernel adapter

## 7. 文档裁剪结论

当前主文档应维持为 4 份:

- `docs/INTEGRATION-GUIDE.md`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT-PLAN.md`
- `docs/API-REFERENCE.md`

其余阶段性接口稿、调试控制台草图、阶段验收稿，不再作为主入口文档保留。

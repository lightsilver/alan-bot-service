# Alan Engine Development Plan

更新时间: 2026-03-10

> 吸收并替代:
> - `docs/alan-upgrade-r1-acceptance.md`
> - `docs/plans/2026-03-05-debug-console-v2-design.md`
> - `docs/RELEASE-NOTES-2026-03.md` 中仍有价值的阶段结论

## 1. 当前目标

当前计划不是只做其中一条线，而是同时推进:

1. `alan-behavior-engine` 内核主线
2. `soulvai2` 对外产品主线

并且要求两者最终在同一套 runtime contract 下工作。

## 2. 已完成基线

### 2.1 服务面

已完成:

1. `soulvai2` 路由上线
2. 单 app / 单 listener
3. `/api/v1/*` 与 `/console/*` 同端口
4. 代理、healthcheck、部署脚本从 `7089/internal` 收口到单 app

### 2.2 PG 真源

已完成:

1. config overrides PG 化
2. model registry PG 化
3. chat sessions / history PG 路径补齐
4. runtime_state PG 化
5. public_life PG 化
6. public_profile / plaza PG 读路径
7. traces / metrics / faults PG 读写
8. goals / proactive 的 PG-scope API 和状态读写

### 2.3 验证

已完成:

1. `public-life` SQLite / PG conformance fixture tests
2. `restart persistence drill`
3. `soulvai2` / `clawti` / `soulvai` / `api-v1` 合同回归
4. behavior-kernel `kernel_entry` 在 `ClawtiEngine` / `SoulvaiEngine` 上的审计回归

## 3. 当前状态判断

### 3.1 已经不是 blocker 的部分

以下已经可用于上线和联调:

1. `soulvai2` 主聊天面
2. `/api/v1/*` 的 PG-scope chat/profile/plaza/debug/goals/proactive
3. 单 app 部署
4. restart persistence 验证

### 3.2 仍未完全收敛的部分

真正剩下的不是“能不能跑”，而是“主产品路径和行为内核契约是否完全一致”。

当前主要差距:

1. `AlanEngine` 仍承载部分 fallback 路由
2. `ClawtiEngine` 虽然已具备大量 PG-backed 能力，但还不是全部 shared kernel 能力的唯一宿主
3. 仍有少量 admin/helper 路径没有完成 PG-scope parity

## 4. 剩余计划

### Phase 1: Product Path / Kernel Contract Convergence

优先级: P0

目标:

让 `soulvai2` 主产品路径与 `alan-behavior-engine` 的 admission / audit / side-effect 契约真正统一。

必须完成:

1. 继续收敛 `ClawtiEngine.run()` 与 `AlanEngine.run()` 的 kernel admission 语义
2. 保证 `kernel_entry` 审计字段在产品路径、trace、debug/export 中一致
3. 确认 side-effect policy 在 PG scope 下与内核契约一致

### Phase 2: Control-Plane and Bootstrap Parity

优先级: P0

目标:

让产品路径和 Alan fallback 共享同一套 bootstrap truth。

必须完成:

1. 复核 `RuntimeBootstrapSource` 是否同时支撑:
   - runtime bootstrap
   - public-profile bootstrap
   - control-plane debug
   - Clawti PG product path
2. 去掉只存在于某一路径上的临时 bootstrap 偏差

### Phase 3: Reduce AlanEngine Production Fallback

优先级: P1

目标:

把 `AlanEngine` 从“生产 fallback 宿主”逐步降成“kernel harness + local mode”。

重点排查:

1. cards / presets / worldbooks 管理
2. custom-emotions
3. memory-extraction admin
4. remaining debug/admin helpers

### Phase 4: Final Product/Kernel Ownership Cleanup

优先级: P2

目标:

明确哪些能力永久属于:

1. shared kernel
2. product adapter
3. local-only ops/admin

避免继续模糊边界。

## 5. 当前验收口径

本文件吸收了旧 `alan-upgrade-r1-acceptance.md` 的验收职责。  
当前最重要的验收不是手工截图，而是以下验证链:

### 5.1 自动化验证

至少应保持以下命令通过:

```bash
npm run typecheck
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
```

### 5.2 上线前 smoke

至少检查:

1. `GET /health`
2. `GET /soulvai2/health`
3. `POST /soulvai2/chat`
4. `POST /soulvai2/chat/stream`
5. `GET /api/v1/health`
6. `GET /api/v1/debug/export` with PG scope
7. `./deploy/healthcheck.sh`

### 5.3 restart persistence drill

上线前应保留这条演练能力:

```bash
npm run drill:restart-persistence
```

## 6. 历史文档处理结论

### 6.1 不再独立保留

以下文档不再作为单独入口恢复:

- `docs/RELEASE-NOTES-2026-03.md`
- `docs/alan-upgrade-r1-acceptance.md`
- `docs/api-v1-interface-spec.md`
- `docs/debug-console-api-v1-examples.md`
- `docs/debug-console-api-v1-openapi.yaml`
- `docs/plans/2026-03-05-debug-console-v2-design.md`

### 6.2 原因

1. 这些文档和当前实现之间有重复甚至冲突
2. 仍然有效的内容已经被吸收到 4 份主文档
3. 阶段性 release notes 和临时设计稿更适合由 git history 保留

## 7. 当前仓库主文档集合

当前建议长期保留的总览文档只有:

- `docs/debug/specs/alan-behavior-engine-dev-spec.md`
- `docs/INTEGRATION-GUIDE.md`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT-PLAN.md`
- `docs/API-REFERENCE.md`

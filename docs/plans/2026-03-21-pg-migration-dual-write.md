# Soulvai2 PG 双环境前置迁移与开发计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 Supabase（测试/本地开发）与 USA-NY PG（生产）始终运行在同一套 `soulvai2` schema 之上，并且所有真实的表结构变更都必须在开始业务开发前先同时完成两边改表，再进入开发与验证。

**Architecture:** 两个环境都统一使用 `soulvai2.*` 作为 canonical schema，不引入运行态双写、不做应用层双库写入。对于任何 PG-backed 功能，先判断是否真的需要 DDL migration；如果需要，就先创建并验证 migration，再先后把同一套 migration 应用到 Supabase 和 USA-NY PG，确认双库 schema 一致后才允许开始代码开发，最后在 Supabase 做功能验证、在 USA-NY PG 做发布前验证。

**Tech Stack:** PostgreSQL, Supabase pooler, USA-NY PG over SSH, bash migration runner, TypeScript, Vitest, `npm run verify:soulvai2:release-gate`

---

## 当前事实

1. `.env.local` 的 `CLAWTI_PG_URL` 当前已指向 `schema=soulvai2`。
2. `.env.server` 的 `CLAWTI_PG_URL` / `ALAN_PG_URL` 当前也都指向 `schema=soulvai2`，且额外设置了 `CLAWTI_PG_SCHEMA=soulvai2`。
3. `scripts/apply-pg-migrations.sh` 会从 PG URL 解析目标 schema，并把已执行 migration 记录到 `public.deploy_migrations_alan_bot_service`。
4. `migrations/003_soulvai2_private_state_schema_fix.sql` 是当前 `soulvai2.*` 的 canonical corrective migration；`002` 是早期误落到 `clawti.*` 的兼容迁移，不应再被当成长期 canonical schema 口径。
5. `impulse_text` 现在已经以 JSON key 的形式持久化在 `alan_private_emotion.snapshot` 里，代码层已经支持读写；单纯增加这个 JSON 字段本身不需要新增表列或 `ALTER TABLE`。
6. `soulvai2.alan_private_emotion` 这张 canonical private emotion 表此前没有被正式纳入 migration，而是还依赖运行时 `CREATE TABLE IF NOT EXISTS`。这次需要补齐真实 migration：`migrations/006_soulvai2_private_emotion.sql`。
7. `soulvai2.alan_behavior_state` 作为主链 user-scoped runtime state 表，也此前缺少正式 migration，并依赖运行时建表。这次同样补齐：`migrations/007_soulvai2_behavior_state.sql`。

## 核心决策

1. Canonical schema 统一为 `soulvai2.*`，不再把 Supabase 视为 `clawti.*` 专用环境。
2. 不做运行态双写，不做 `clawti-pool.ts` 双库写入，也不引入 logical replication 作为当前方案前提。
3. 所有真实 schema 变更必须先改表，再开发代码；没有通过双库改表 gate，不允许开始业务开发。
4. 测试职责分离：
   - Supabase 负责开发期功能验证与回归。
   - USA-NY PG 负责 migration 完整性验证、发布前验证、release gate 验证。
5. 如果需求只是 JSONB payload 内容变化，且不涉及列、索引、约束、表名、schema 名变化，则不应凭空创建 migration 文件。
6. 当前例外是：虽然 `impulse_text` 自身不是 DDL 需求，但承载它的 canonical user-scoped 表 `soulvai2.alan_private_emotion` 尚未 migration 化，因此本轮必须补这一张表的 migration。
7. 同理，`alan_behavior_state` 这类已经被认定为主链 canonical 的 user-scoped state 表，也不应继续依赖运行时建表。

## 非目标

1. 不在本计划里做运行态双库同步。
2. 不把生产库当作开发调试环境。
3. 不为“可能以后会用到”的字段预建 migration。
4. 不在没有真实 DDL 需求时创建空 migration 或伪 migration。

## Gate 规则

### Gate A: 双库 schema 前置就绪

在任何业务代码开发前，必须完成以下检查：

1. Supabase 已应用本次所需 migration。
2. USA-NY PG 已应用同一批 migration。
3. 两边 `public.deploy_migrations_alan_bot_service` 记录一致。
4. 本次涉及的 `soulvai2.*` 目标表、列、索引、约束都已存在。

未通过 Gate A，不进入开发阶段。

### Gate B: 开发只面向已落地 schema

代码开发时默认假设：

1. 测试库与生产库都已经具备新 schema。
2. 业务代码不需要兼容“测试库有新列但生产库没有”的中间态。
3. 如需兼容旧数据内容，可做读路径容错；但不为“库结构尚未更新”补 runtime fallback。

### Gate C: 功能验证先在 Supabase 完成

1. 本地开发、单测、集成验证都连 Supabase。
2. 涉及 `soulvai2` 主链的回归，至少补齐相关测试与必要脚本验证。
3. 如变更触及发布约束，还需要通过 `npm run verify:soulvai2:release-gate`。

### Gate D: 发布前验证在 USA-NY PG 完成

1. 先确认 production migration 已应用。
2. 再进行发布前 smoke / gate 验证。
3. 验证通过后才允许部署对应代码。

## 推荐执行命令

以下命令是本计划的默认执行路径。

### 1. 在 Supabase 应用 migration

```bash
./scripts/apply-pg-migrations.sh --env-file .env.local
```

### 2. 在 USA-NY PG 应用 migration

```bash
ssh usa-ny 'cd /root/p/alan-bot-service && ./scripts/apply-pg-migrations.sh --env-file .env.server'
```

### 3. 检查 migration 记录

```sql
SELECT filename, checksum, applied_at
FROM public.deploy_migrations_alan_bot_service
ORDER BY filename;
```

### 4. 检查关键表是否存在

```sql
SELECT
  to_regclass('soulvai2.alan_private_emotion') AS emotion_table,
  to_regclass('soulvai2.alan_behavior_state') AS behavior_state_table,
  to_regclass('soulvai2.alan_profile_locale') AS profile_locale_table,
  to_regclass('soulvai2.alan_collective_snapshot') AS collective_snapshot_table;
```

### 5. 检查 `alan_private_emotion` 样本

```sql
SELECT workspace_key, user_id, updated_at
FROM soulvai2.alan_private_emotion
ORDER BY updated_at DESC
LIMIT 20;
```

### 6. 检查 `impulse_text` 是否已写入 JSONB snapshot

```sql
SELECT workspace_key, user_id, snapshot ? 'impulse_text' AS has_impulse_text
FROM soulvai2.alan_private_emotion
ORDER BY updated_at DESC
LIMIT 20;
```

## 风险与缓解

1. 风险：两个库 migration 版本不一致，开发阶段出现“测试可用、生产缺表”。
   缓解：把双库 migration 完成作为硬 gate，开发前先做。

2. 风险：把“JSONB key 不需要新列”和“承载该 key 的目标表已经被 migration 管住”混为一谈，导致表本身漏管。
   缓解：区分“字段不需要 DDL”和“目标表是否已被 migration 管理”这两个问题；本轮补齐 `006_soulvai2_private_emotion.sql`。

3. 风险：像 `alan_behavior_state` 这样的主链表继续依赖运行时建表，导致 migration 记录与真实生产依赖脱节。
   缓解：把 canonical user-scoped state 表全部迁回 migration 管理，本轮补齐 `007_soulvai2_behavior_state.sql`。

4. 风险：生产库被当作功能联调环境，导致验证与调试边界模糊。
   缓解：功能验证固定在 Supabase，生产只做 migration/gate/smoke。

5. 风险：`002` / `003` / `006` / `007` 语义被混淆，继续把 `clawti.*` 或运行时建表当长期真相源。
   缓解：文档、代码、验证都统一以 `soulvai2.*` + migration 管表为准。

## 回滚原则

1. 如果 migration 尚未开始写代码，回滚优先通过停止后续开发和修正 migration 方案完成。
2. 如果某个 migration 已在 Supabase 成功、但 USA-NY PG 失败，则暂停开发，先修复 migration，再补齐生产环境，避免代码先行。
3. 如果代码已开发但 production gate 未通过，不发布代码，不通过 runtime fallback 绕过 schema 问题。
4. destructive 迁移必须单独评审，不纳入当前默认流程。

## 实施任务

### Task 1: 确认本次需求是否真的需要 DDL migration

**Files:**
- Modify: `docs/plans/2026-03-21-pg-migration-dual-write.md`
- Read: `migrations/001_add_clawti_tables.sql`
- Read: `migrations/002_soulvai2_private_state_refactor.sql`
- Read: `migrations/003_soulvai2_private_state_schema_fix.sql`
- Read: `migrations/004_soulvai2_alan_profile_locale.sql`
- Read: `migrations/005_deprecate_shared_proactive_tables.sql`
- Read: `scripts/apply-pg-migrations.sh`
- Read: `src/storage/pg/clawti-engine.ts`
- Read: `src/types/index.ts`

**Step 1: 先判断变更类型**

如果本次变更属于以下情况之一，则需要新增 migration：

1. 新表
2. 新列
3. 新索引
4. 新约束
5. 表重命名
6. schema 内对象迁移

如果只是 JSONB payload 新 key、读取逻辑调整、写入逻辑调整，则不新增 migration。

**Step 2: 对当前 `impulse_text` 与 private emotion 表明确结论**

当前结论是：

1. `impulse_text` 已作为 `EmotionSnapshot` 的可选字段存在于类型中。
2. `clawti-engine` 已经把 `IMPULSE.md` 内容写回 `alan_private_emotion.snapshot`。
3. 因为 `snapshot` 是 JSONB，所以这不是 DDL 问题。
4. 但 `soulvai2.alan_private_emotion` 目标表本身缺少正式 migration，这才是当前真正的 DDL 缺口。
5. `alan_behavior_state` 也属于主链 canonical state 表，不能继续仅靠运行时建表维持。

**Step 3: 记录决策**

把“新增 `006_soulvai2_private_emotion.sql` 与 `007_soulvai2_behavior_state.sql`，但不为 `impulse_text` 单独建列级 migration”作为当前方案结论保留在本计划里。

### Task 2: 为真实 DDL 需求先补 migration 与 migration 测试

**Files:**
- Create: `migrations/NNN_<feature>.sql`
- Create: `src/storage/pg/__tests__/migration_<feature>.test.ts`
- Modify: `docs/plans/2026-03-21-pg-migration-dual-write.md`

**Step 1: 先写 migration 测试**

针对新 migration，先写一个 focused test，至少验证：

1. migration 文件存在
2. SQL 明确落到 `soulvai2.*`
3. 不会把新的 canonical 对象继续写到 `clawti.*`

**Step 2: 再写最小 migration**

只写这次功能真正需要的 DDL，不提前做无关扩展。

**Step 3: 本地跑 migration 测试**

Run:

```bash
npx vitest run src/storage/pg/__tests__/migration_<feature>.test.ts
```

Expected: PASS

### Task 3: 在 Supabase 先完成 migration

**Files:**
- Read: `.env.local`
- Read: `scripts/apply-pg-migrations.sh`
- Read: `migrations/*.sql`

**Step 1: 运行 migration**

Run:

```bash
./scripts/apply-pg-migrations.sh --env-file .env.local
```

**Step 2: 检查 migration table**

确认 `public.deploy_migrations_alan_bot_service` 已记录本次 migration。

**Step 3: 检查目标 schema**

确认本次功能依赖的 `soulvai2.*` 对象已经存在。

### Task 4: 在 USA-NY PG 立即完成同一批 migration

**Files:**
- Read: `.env.server`
- Read: `scripts/apply-pg-migrations.sh`
- Read: `migrations/*.sql`
- Read: `deploy.sh`

**Step 1: 远程运行 migration**

Run:

```bash
ssh usa-ny 'cd /root/p/alan-bot-service && ./scripts/apply-pg-migrations.sh --env-file .env.server'
```

**Step 2: 检查 migration table**

确认生产环境的 migration 记录与 Supabase 一致。

**Step 3: 只要 USA-NY PG 未通过，就不进入代码开发**

这一步是硬门槛，不允许“先写代码，之后再补 production schema”。

### Task 5: 双库 schema 对齐验证

**Files:**
- Read: `scripts/apply-pg-migrations.sh`
- Read: `docs/plans/2026-03-21-pg-migration-dual-write.md`

**Step 1: 对比 migration 记录**

对比 Supabase 与 USA-NY PG 的：

1. filename
2. checksum
3. applied_at 顺序

**Step 2: 对比目标对象**

至少确认：

1. 关键表存在
2. 关键列存在
3. 关键索引存在
4. 关键约束存在

**Step 3: 形成 Gate A 结论**

只有双库都完成验证，才进入开发任务。

### Task 6: 基于已改好的 schema 开发业务代码

**Files:**
- Modify: `src/**` 中与具体功能直接相关的文件
- Modify: `src/**/__tests__/*` 中与具体功能直接相关的测试
- Modify: `docs/plans/2026-03-21-pg-migration-dual-write.md`

**Step 1: 默认只面向新 schema 写代码**

不要引入“双库结构不一致”的运行态兼容逻辑。

**Step 2: 先写失败测试**

新增或调整最小测试，覆盖本次功能的读写路径。

**Step 3: 再写最小实现**

只实现当前功能所需的逻辑，不顺手扩展 schema 兼容层。

### Task 7: 在 Supabase 完成功能验证

**Files:**
- Test: `src/**/__tests__/*`
- Test: feature-specific scripts or drills

**Step 1: 跑本次变更的 focused tests**

至少包含：

1. migration test
2. 业务逻辑单测
3. 与 PG 交互相关的 focused integration tests

**Step 2: 如变更触及主链发布约束，再跑 release gate**

Run:

```bash
npm run verify:soulvai2:release-gate
```

Expected: PASS

**Step 3: 补充必要的手工验证**

如果变更涉及真实 PG 数据读写，补一个最小 drill 或 SQL spot check。

### Task 8: 在 USA-NY PG 完成发布前验证

**Files:**
- Read: `deploy.sh`
- Read: `.env.server`
- Read: `docs/plans/2026-03-21-pg-migration-dual-write.md`

**Step 1: 确认 production migration 已就绪**

再次确认 migration table 与目标对象都正确。

**Step 2: 跑发布前验证**

至少包含：

1. service health
2. feature-related smoke verification
3. `npm run verify:soulvai2:release-gate`（如变更触及主链约束）

**Step 3: 验证失败则阻断发布**

不得通过临时关闭校验或回退到旧 schema 假设来绕过失败。

## 完成标准

满足以下条件才算完成：

1. 测试库与生产库都运行在同一套 `soulvai2` schema 版本上。
2. 不存在运行态双写、双库同步、逻辑复制前置依赖。
3. 真实 DDL 变更都先完成双库改表，再开始开发。
4. 如果需求只是 JSONB payload 变化，则不会误建 migration。
5. Supabase 功能验证通过。
6. USA-NY PG 发布前验证通过。

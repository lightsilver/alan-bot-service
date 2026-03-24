# Alan Bot Service Memory V2 Plan (Revised)

## Context

当前项目已经具备一套可用的长期记忆系统：
- 结构化记忆分为 `facts` / `episodes` / `affective traces` / `commitments`，定义于 `src/memory/types.ts`
- 写入链路为 `pipeline -> update_memory -> structured store -> PG mirror`，核心在 `src/coordinator/pipeline.ts`、`src/memory/store.ts`、`src/storage/pg/clawti-memory-pg.ts`
- 读取链路为 `getPromptContext()` -> `memoryContext` -> L3 prompt 注入，核心在 `src/memory/store.ts`、`src/coordinator/pipeline.ts`、`src/coordinator/prompt-assembler.ts`
- PG 模式已具备 `(workspace_key, user_id)` 私有 scope 隔离，核心在 `src/storage/pg/clawti-engine.ts`

这次变更不是重做 memory，而是把当前 memory 从“结构化摘要记忆”升级为“结构化摘要 + 可回放 journal + 原子事实 + 未来导向 + 分层检索”的 Memory V2，同时保留现有 API、PG 架构和 commitments 行为。

本方案吸收两类启发：
- **memU 的工程启发**：stage 显式、scope 一等公民、读写路径可观测、检索有 short-circuit 思维
- **EverMemOS 的模型启发**：叙事记忆、原子事实、未来事项应分层处理，而不是混在一个大桶里

但本方案不照搬它们的完整系统，而是翻译成适合当前仓库的版本：
- 继续使用 PG + `(workspace_key, user_id)` scope 隔离
- 继续以单字符串 `memoryContext` 作为 prompt 接缝
- 第一阶段不上 Mongo / ES / Milvus / Redis，也不上 agentic retrieval

## Key Design Corrections

本修订版吸收了对上一版方案的关键反馈，重点纠正以下问题：

1. **术语收口**
   - 原方案把原始 turn/event substrate 命名为 `EventLog`，这会与 EverMemOS 中“原子事实层”的 `EventLog` 语义冲突。
   - 修订后统一使用 **Memory Turn Journal**（或 `memory_turn_journal`）表示原始可回放事件流。
   - `EventLog` 这个名字不再用于第一阶段，避免和原子事实层混淆。

2. **阶段顺序调整**
   - 原方案过早把 `MemCell` 放在前面。
   - 当前仓库最稳定的接缝，其实是 `getPromptContext()` 直接把四类结构化记忆格式化成 prompt 字符串，因此最高 ROI 的第一步应是 **LayeredMemoryContext**，不是先引入一个语义上并不纯粹的 MemCell 层。

3. **保留 commitments 的运行态地位**
   - `commitments` 不是纯粹的兼容投影，而是当前系统里的 operational store，承载 due / reminder / auto-close 行为。
   - 修订后：`commitments` 继续是一等运行态存储；`foresight` 是相邻层，可通过 `linked_commitment_id` 与其关联，但不替代它。

4. **弱化对 MemCell 的错误等价**
   - 当前仓库没有 EverMemOS 那种 boundary-detected raw unit。
   - 因此，不能把“从现有 structured memory 投影出的记录”直接等价为 MemCell。
   - 修订后：先做 **journal + derived records**。只有在后续确实需要 boundary detection / replay explainability 时，才引入真正意义上的 MemCell。

5. **让 Layered retrieval 真正 query-aware**
   - 当前 `getPromptContext()` 只接收 limit，不接收当前 turn/query 文本。
   - 如果不显式传入 query text，Phase 2 中承诺的 lexical overlap / tags overlap 只能停留在概念层，无法稳定落地。
   - 修订后：`LayeredMemoryContext` 必须显式接收 `query_text`，通常由当前用户 turn 提供。

6. **收紧 selector / projector / persistence 边界**
   - 即使后续完全切到 PG-only，也不能让“分层选择与格式化”直接吞掉 PG journal / projector / replay 责任。
   - 否则 retrieval 逻辑、投影逻辑、持久化逻辑会重新缠成一个大块，后续 parity、rebuild、cache invalidation 会很难维护。
   - 修订后：selector / formatter 保持 domain-oriented；journal/projector/cache invalidation 仍由 PG adapter / engine orchestration 承担。

## Requirements Restatement

### 业务目标
1. 保留现有四类结构化记忆和 prompt 集成方式。
2. 引入可回放的原始 journal 层，作为后续派生层与 rebuild / parity 的基础。
3. 把当前扁平 `getPromptContext()` 升级成内部的分层检索，但对 prompt-assembler 仍保持单一 `memoryContext` 字符串接口。
4. 引入原子事实层，解决 episode 长摘要承担精确 recall 的问题。
5. 引入面向未来的 memory 层，承载 commitments 之外的 explicit plan / follow-up / upcoming context。
6. 保持 PG-backed 架构，不引入重型新基础设施。

### 非目标
1. 不重写成全新 memory 引擎。
2. 不在第一阶段引入 embedding/vector infra。
3. 不在第一阶段引入 BM25 + vector + RRF + agentic retrieval。
4. 不在第一阶段改动共享/私有 memory 混合检索策略。
5. 不移除现有 `/api/v1/memory/snapshot` 与 commitments 接口。
6. 不把 derived records 强命名为 MemCell，除非后续真的做 boundary-detected raw unit。

## Source of Truth / Ownership Matrix

| Layer / Artifact | Write Owner | Read Owner | Source of Truth | Notes |
|---|---|---|---|---|
| `commitments` | store / engine | selector + routes | commitments tables | operational state；due/reminder/auto-close 的唯一运行态来源 |
| `memory_turn_journal` | engine | projector / replay / debug | journal tables | append-only，可回放基座 |
| `memory_projection_state` | projector / engine | projector / admin | projection_state tables | projector watermark / status，不承载业务语义 |
| `atomic_fact_records` | projector | selector / admin | atomic facts tables | derived read model；精确 recall |
| `foresight_records` | projector | selector / admin | foresight tables | derived read model；future-oriented recall |
| `LayeredMemorySelectorSources` | engine / PG adapter 组装 | selector | none | 只读输入载体，不落库 |
| `LayeredMemoryContext` | selector | formatter / parity | none | 中间态选择结果，不落库 |
| formatted `memoryContext` | formatter | pipeline only | none | prompt ephemeral output，不作为持久化来源 |

Ownership rules:
- source of truth 只能有一个，不允许 selector/formatter 反向写回业务状态
- derived read models 允许重放重建，但不反向成为 commitments / journal 的写入来源
- admin/debug 接口默认只读，不通过 ownership matrix 反向触发 mutation

## Current Architecture Baseline

### 当前 memory 类型
- `src/memory/types.ts`
  - `FactMemory`
  - `EpisodeMemory`
  - `AffectiveTraceMemory`
  - `CommitmentMemory`
  - `StructuredMemorySnapshot`

### 当前写入
- `src/memory/store.ts:62`
  - `ingest()` 会从文本中提取并写入 episode / fact / commitment / affective
- `src/memory/store.ts:542`
  - `ingestTagged()` 是当前最清晰的确定性扩展点
- `src/coordinator/pipeline.ts:414`
  - `memory_consolidation` 生成 `update_memory` action
- `src/storage/pg/clawti-engine.ts:399`
  - `update_memory` action 最终进入 structured memory ingest
- `src/storage/pg/clawti-memory-pg.ts:185`
  - PG 模式双写：structured snapshot + append-only memory row

### 当前读取
- `src/memory/store.ts:453`
  - `getStructuredSnapshot()`
- `src/memory/store.ts:488`
  - `getPromptContext()`
- `src/coordinator/pipeline.ts:626`
  - prompt 组装前从 structured store 读取 `memoryContext`
- `src/coordinator/prompt-assembler.ts`
  - L3 接收单一 `memoryContext`

### 当前行为语义
- `commitments` 具备 due / reminder / auto-close 等运行态能力，核心在：
  - `src/memory/store.ts:215`
  - `src/memory/store.ts:246`
  - `src/memory/store.ts:254`
  - `src/memory/store.ts:323`
  - `src/storage/pg/clawti-engine.ts:373`

### 当前接口
- `src/server/routes/api-v1.ts`
  - commitments / snapshot / persist-stats
- `src/server/routes/admin.ts`
  - local admin memory inspection

### 当前已知收口缺口
- 当前 `getPromptContext()` 会更新 episode 的 `last_recalled_at`，因此 parity/debug 不能直接调用它作为只读比较基线。
- 当前 commitments public/admin route 在 V2 rollout 前仍需彻底核对 `user_id` thread-through，确保 list/status 修改不会在 private scope 下退回 shared 口径。
- 当前 `memoryContext` 生成是 query-blind 的；如果 Phase 2 不显式引入 `query_text`，就无法真实支持 lexical overlap 排序。

## Recommended Approach

推荐采用 **四阶段渐进式兼容演进**：

1. **Phase 1 — Memory Turn Journal + Projection State**
   - 先建立可回放 journal，不改变 prompt 行为。
2. **Phase 2 — Query-aware LayeredMemoryContext**
   - 先升级 retrieval seam，输入仍主要来自当前四类结构化记忆，输出仍是单个 `memoryContext`。
3. **Phase 3 — Atomic Fact Records + Foresight Records**
   - 新增精确事实层与未来事项层，补齐 recall 能力。
4. **Phase 4 — Optional MemCell / Boundary-Detected Unit**
   - 仅在确认真的需要 boundary detection / replay explainability 时引入真正的 MemCell。

这个顺序更贴合当前仓库现状：
- 先做 journal，解决可回放与 parity 的基础设施
- 再做 LayeredMemoryContext，解决当前最直接的 prompt 质量问题
- 然后才加新的 memory layer
- 最后视需要再上更抽象的对话单元层

## Detailed Design

### Phase 1 — Memory Turn Journal + Projection State

#### 目标
建立 scope-aware、append-only、可回放的原始事件流，为后续派生层、parity、rebuild、debug 提供统一基座。

#### 命名说明
这里不使用 `EventLog`，避免与 EverMemOS 中“原子事实层”的 EventLog 概念冲突。

推荐命名：
- `memory_turn_journal`
- `memory_projection_state`

#### 设计
新增 PG 表，shared/private 分离，保持现有模式：
- `clawti.alan_memory_turn_journal`
- `clawti.alan_private_memory_turn_journal`
- `clawti.alan_memory_projection_state`
- `clawti.alan_private_memory_projection_state`

建议字段：
- `id`
- `journal_seq`（按 scope 单调递增的重放顺序键）
- `workspace_key`
- `user_id`（private）
- `event_type`
- `source_class`（供 projector 使用的标准化来源类别）
- `turn_id`
- `occurred_at`
- `actor_role`
- `source`
- `content_text`
- `content_json`
- `correlation_id`
- `causation_event_id`
- `metadata`

建议初始 journal event type：
- `turn.user`
- `turn.assistant`
- `memory.write`
- `memory.summary`
- `memory.commitment_status_changed`
- `proactive.reminder_sent`

说明：
- 第一阶段 journal 只承担“原始事件可回放”职责，不承担原子事实语义。
- 结构化细分如 atomic fact / foresight 放到后续阶段。
- `id` 可继续使用 UUID，但 replay/catch-up 的 canonical 顺序语义由 `journal_seq` 承担。
- `source_class` 用于给后续 projector 提供稳定 provenance，不允许仅靠自由文本 `source` 推断来源类别。

#### 实施位置
- `src/storage/pg/clawti-memory-pg.ts`
  - 新增 DDL、append helper、projection watermark helper
- `src/storage/pg/clawti-engine.ts`
  - 基于现有 scope key + serialized runtime queue 增加 journal 写入
- `src/coordinator/pipeline.ts`
  - 在 turn 处理链路中追加 user turn / assistant turn / memory.write 事件

#### 行为约束
- 不改变 `getPromptContext()`
- 不改变现有 snapshot / commitments 行为
- 不改变当前 prompt 输出
- **Phase 1 采用双写过渡**：继续保留现有 `clawti.alan_memory` / `clawti.alan_private_memory` append-only log，同时新增 `memory_turn_journal`
- **preload 优先级**：structured tables -> journal projector state -> legacy `alan_memory`
- **退役条件**：只有在 journal parity 对所有 scope 持续稳定后，才能停止把 `alan_memory` 作为 bootstrap fallback
- **Phase 1 release blocker**：commitments 的 list/status public/admin path 必须先补齐 `user_id` end-to-end thread-through，再允许把 journaling/parity 结果作为可信基线

#### Journal Emission Matrix
Phase 1 需要明确所有 journal emit 点，而不仅是 pipeline turn handling：
- user turn / assistant turn：由 `src/coordinator/pipeline.ts` 负责写入 `turn.user` / `turn.assistant`
- `StructuredMemoryStore.ingest()` 或其 PG 适配写入：补充 `memory.write` / `memory.summary`
- `setCommitmentStatus()`：必须发出 `memory.commitment_status_changed`
- `markCommitmentReminded()`：必须发出 `proactive.reminder_sent`
- `autoCloseCommitmentFromUserMessage()`：必须发出状态变更事件，并关联 triggering user turn
- 通过 admin/public route 触发的 commitment 更新，也必须统一走 engine/store journaling path，避免旁路修改

#### Projector Provenance Contract
凡是后续可能进入 atomic fact / foresight projector 的 journal event，必须保留标准化 provenance，而不是让 projector 自行猜测来源。最低要求：
- `source_class` 必须是有限枚举，而不是自由文本
- 第一版建议枚举：
  - `structured_write`
  - `tagged_memory`
  - `raw_turn`
  - `episode_fallback`
  - `commitment_transition`
  - `proactive_side_effect`
- `source` 仍可保留为实现细节字符串，但 precedence / projector policy 一律基于 `source_class`
- 如果同一事件缺失 `source_class`，projector 应降级为保守模式或拒绝把该事件作为高优先级 canonical source

#### Journal Causal Phase Contract
同一 turn 内不强行定义单一死板总序，而定义 canonical causal phases：
1. `turn.user`
2. optional pre-reply state transitions
3. `turn.assistant`
4. optional post-reply `memory.write` / `memory.summary`
5. optional proactive / reminder side effects

约束：
- `journal_seq` 必须在同一 scope 内保持单调递增
- 同一 turn 的事件必须能被映射到上述 phase 之一
- 为了与当前 runtime 保持一致，第一版默认把由 `update_memory` 派生的 `memory.write` / `memory.summary` 视为 phase 4，而不是 phase 2
- `memory.commitment_status_changed` 可以出现在 phase 2、phase 4 或 phase 5，取决于它是回复前状态变化、回复生成伴随状态变化，还是后续副作用
- `proactive.reminder_sent` 默认属于 phase 5，除非实现明确要求其先于 reply 发生
- replay/parity 应以 phase-aware causal ordering 为准，而不是假设所有事件都能用一条固定总序描述
- 如果后续实现故意把某类 `memory.write` 提前到 reply 前，必须在 projector/version contract 中显式声明这一行为改变，不能静默改变因果口径

#### Projection State Contract
`memory_projection_state` 需要显式定义为 projector 级状态，而不是模糊的全局 watermark。建议最小 schema：
- 唯一键：`(workspace_key, user_id, projector_name)`
- 字段：`last_applied_seq`, `last_event_id`, `last_replayed_at`, `projector_version`, `status`, `last_error`
- `last_applied_seq` 是 replay/catch-up 的 canonical 顺序基线
- `last_event_id` 仅作为 debug pointer，不承担排序语义
- cache invalidation、catch-up replay、rebuild checkpoint 都基于该状态进行

#### Admin 可见性
新增 admin-only 观察接口：
- `GET /admin/memory/journal`
- `GET /admin/memory/projection-state`

先不增加 public v2 API。当前对外路由在 Phase 1-3 保持不变，新能力先走 admin-only surfaces；只有在 parity、token budget、commitment regression 全部通过后，才考虑增加只读 public opt-in 视图。

#### 验证
- 每次用户 turn / assistant turn / memory write 都能落 journal
- public/private scope 不串写
- commitments 自动关闭逻辑不回归
- replay 所需最小信息齐备
- 同一 scope 内 `journal_seq` 单调可重放
- commitments route 触发的更新不绕过 private scope 与 journaling path

---

### Phase 2 — Query-aware LayeredMemoryContext

#### 目标
在不引入重型新 memory model 的前提下，先升级当前 prompt memory 接缝。

#### 核心思想
当前最稳定的接口不是“某个 memory ontology”，而是：
- `getStructuredSnapshot()` -> `getPromptContext()` -> `memoryContext` -> L3

所以第二阶段应先引入内部结构体：
- `LayeredMemoryContext`

它的职责是：
- 从现有四类结构化记忆 + journal recent signals 中选取信息
- 按不同记忆目标分层组织
- 最后仍然格式化成同一个 `memoryContext: string`

同时要显式区分三层职责：
- `LayeredMemorySelector`：负责 query-aware 选层与排序
- `LayeredMemoryFormatter`：负责 budget 裁剪与文本格式化
- journal / projector / replay orchestration：继续留在 PG adapter / engine，不回塞进 selector

即使后续完全切到 PG-only，这个边界也不应消失。

#### 建议输入
```ts
interface LayeredMemoryContextInput {
  query_text: string
  now_iso?: string
  fact_limit?: number
  episode_limit?: number
  affective_limit?: number
  commitment_limit?: number
  include_recent_signals?: boolean
}
```

说明：
- `query_text` 通常由当前用户 turn 提供
- admin parity / debug route 也必须显式传入 query text，不能依赖隐式全局状态
- 没有 `query_text` 时，Phase 2 只能退化到 recency/salience 模式，不能声称具备 lexical overlap 排序

#### Selector Input Contract
`LayeredMemorySelector` 必须只依赖显式传入的只读 domain records，而不是自行访问 PG / journal / projector。建议最小 sources 合约：

```ts
interface LayeredMemorySelectorSources {
  facts: FactMemory[]
  episodes: EpisodeMemory[]
  affective: AffectiveTraceMemory[]
  commitments: CommitmentMemory[]
  recent_signals: Array<{ summary: string; source_event_id?: number; occurred_at?: string }>
  atomic_facts?: AtomicFactRecord[]
  foresight?: ForesightRecord[]
}
```

边界要求：
- selector 只负责 query-aware ranking / filtering / per-layer selection
- formatter 只负责 budget 裁剪与文本输出
- engine / PG adapter 只负责组装 `LayeredMemorySelectorSources`，不吞掉 ranking policy
- selector 不得直接读 DB、不得直接触发 projector、不得修改 recall metadata

#### 建议结构
```ts
interface LayeredMemoryContext {
  immediate_state: {
    commitments: CommitmentMemory[]
    affective: AffectiveTraceMemory[]
    recent_signals: Array<{ summary: string; source_event_id?: number }>
  }
  stable_memory: {
    facts: FactMemory[]
  }
  relevant_episodes: {
    episodes: EpisodeMemory[]
  }
  future_context: {
    foresight_summaries?: string[]
  }
}
```

#### 第一版检索策略
第一版不引入 vector，只做 deterministic retrieval：
- recency
- salience
- lexical overlap，显式基于 `query_text`
- tags overlap，显式基于 `query_text` / extracted tokens
- time-window
- recall metadata，如 `last_recalled_at`
- per-layer budget

#### 分层建议
1. **Immediate State**
   - due/open commitments
   - 最新 affective state
   - recent turn signals / unresolved hints

2. **Stable Memory**
   - durable facts

3. **Relevant Episodes**
   - 基于 recency + salience + lexical match 选取

4. **Future Context**
   - 第二阶段可以先为空，或仅用 commitments 生成轻量 future hints

#### 实施位置
- `src/memory/store.ts`
  - 新增 `getLayeredMemoryContext(input)`
  - 新增 `formatLayeredMemoryContext()`
  - `getPromptContext()` 可在真实 prompt path 中内部委托到新 selector + formatter，保持旧接口不变
- `src/storage/pg/clawti-memory-pg.ts`
  - 对应增加 layered retrieval 入口
  - 负责把 journal recent signals / derived records 组装成 selector 输入，而不是让 selector 直接依赖 PG projector
- `src/storage/pg/clawti-engine.ts`
  - 增加 `getLayeredMemoryContext(input)`
  - pipeline 负责把当前用户 turn 文本作为 `query_text` 传入
- `src/coordinator/pipeline.ts`
  - 仍读取单个 `memoryContext`，不改 `prompt-assembler` 接口

#### 为什么这一步优先级最高
- 不需要新 ontology 就能先提高 recall 质量
- 不会破坏当前 prompt seam
- 能为后续 atomic fact / foresight 提供稳定插槽

#### Admin 可见性
新增：
- `GET /admin/memory/layers`
- `GET /admin/memory/parity`

`parity` 用于比较：
- 旧 formatter 输出
- 新 layered formatter 输出
- 各层 item 来源与 budget 截断情况

#### Side-Effect-Free Parity Contract
parity/debug 接口必须是只读比较，不得污染 recall 元数据：
- 旧路径不能直接调用会修改 `last_recalled_at` 的 `getPromptContext()`
- old/new 两边都必须基于 non-mutating snapshot 构造比较结果
- parity endpoint 应显式使用 `markEpisodeRecalled: false`
- 只有真实 prompt 读取路径才允许更新 recall metadata

#### 验证
- golden fixtures 比较 old/new prompt memory
- due commitments / affective carryover / user facts recall 不回归
- prompt token 预算可控
- query-aware ranking 能证明确实使用了当前 turn/query 文本，而不是只做全局 recency 排序
- parity endpoint 不产生 recall side effects

---

### Phase 3 — Atomic Fact Records + Foresight Records

#### 目标
补足当前系统最缺的两层：
- 精确 recall 用的原子事实层
- future-oriented recall 用的未来事项层

#### 3A. Atomic Fact Records

##### 目标
不再让长 episode 摘要承担精确事实 recall。

##### 命名
为避免和 journal 混淆，这一层统一命名为：
- `atomic_fact_records`

不再使用 `event_log_records` 作为本方案中的别名。

##### 设计
新增 PG 表：
- `clawti.alan_memory_atomic_facts`
- `clawti.alan_private_memory_atomic_facts`

建议字段：
- `id`
- `projection_key`（deterministic upsert key）
- `workspace_key`
- `user_id`（private）
- `fact_text`
- `fact_key`（可选）
- `timestamp`
- `confidence`
- `salience`
- `source_event_id`
- `source_memory_type`
- `source_memory_id`
- `evidence jsonb`
- `metadata jsonb`

##### 语义
- 一条记录只表示一个 atomic fact
- 可以从 journal、episode、memory.write 中投影生成
- 用于回答“谁在什么时候说了什么/发生了什么”这类问题
- `projection_key` 必须可由 projector 重算，保证 replay 时 upsert 幂等，而不是重复插入

##### Projection Contract
- `projection_key` 推荐由 `scope + projector_name + source_event_id + fact_ordinal/hash` 组成
- projector replay 必须走 upsert，不允许同一 source event 重放后生成重复 atomic fact rows
- `source_event_id + source_memory_type + source_memory_id` 主要用于 explainability，不替代 `projection_key` 的幂等职责

##### Atomic Fact Source Precedence
当同一语义事实可以从多个来源投影时，必须定义 precedence，避免重复、冲突和 evidence 漂移。第一版建议顺序：
1. explicit structured memory write
2. explicit tagged memory
3. recent user / assistant turn extraction
4. episode-derived fallback

冲突消解规则：
- 更接近原始输入的来源优先作为 canonical evidence
- episode-derived facts 只作为 recall fallback，不覆盖更高优先级 atomic fact
- 如果 normalized claim 相同且高优先级来源已存在，低优先级来源只更新 explainability/evidence 聚合，不单独生成新主记录
- replay 时仍以 `projection_key` 为 upsert 基准，precedence 只决定 canonical source，不改变幂等规则
- 上述 precedence 必须依赖标准化 `source_class` 判定，而不是依赖自由文本 `source`
- 如果输入事件缺少 `source_class`，不得把它提升为高优先级 canonical source；最多作为保守 fallback 或仅补充 evidence

##### 检索用途
- 精确 recall
- 时间线回溯
- 辅助 episode grounding

#### 3B. Foresight Records

##### 目标
承载 commitments 之外的 future-oriented memory。

##### 重要原则
- `commitments` 保持一等 operational store
- `foresight` 是相邻层，不替代 commitments
- `foresight` 可以 `linked_commitment_id`

##### 设计
新增 PG 表：
- `clawti.alan_memory_foresight`
- `clawti.alan_private_memory_foresight`

建议字段：
- `id`
- `foresight_key`
- `projection_key`（deterministic upsert key）
- `foresight_type`
- `summary`
- `status` (`open` / `fulfilled` / `expired` / `dismissed`)
- `confidence`
- `valid_from`
- `valid_until`
- `horizon_at`
- `priority`
- `linked_commitment_id`
- `source_event_id`
- `evidence jsonb`
- `updated_at`

建议初始 foresight type：
- `due_commitment`
- `explicit_plan`
- `follow_up_opportunity`
- `unresolved_thread`

##### 约束
- 第一版只收 explicit 或 high-confidence inference
- 不做长周期 speculative inference
- 每条 foresight 都必须带 evidence / confidence / validity window
- `commitments` 仍然是 due / reminder / auto-close 的唯一运行态来源
- `foresight` 不是第二套 commitments store
- 对于 `due_commitment` 类型，`linked_commitment_id` 在第一版中应为必填
- commitment 的变更、完成、取消或自动关闭，必须自动更新或失效对应的 derived foresight record
- `projection_key` / `foresight_key` 必须定义唯一约束与 upsert 规则，保证 replay 幂等
##### Foresight Update / Supersede Rules
`foresight` 更新必须基于明确判定，而不是抽象的“语义未变/变化”。第一版建议：

| 情况 | 处理 |
|---|---|
| normalized claim 不变，`foresight_type` 不变，`linked_commitment_id` 不变，仅 summary 文案优化 | 更新原记录 |
| normalized claim 不变，时间窗小幅调整（如 `valid_until`/`horizon_at` 调整） | 更新原记录 |
| normalized claim 不变，confidence 从 inferred 升为 explicit，且 type/link 不变 | 升级原记录 |
| `foresight_type` 变化 | supersede 旧记录并创建新记录 |
| `linked_commitment_id` 变化 | supersede 旧记录并创建新记录 |
| normalized claim 本体变化 | supersede 旧记录并创建新记录 |
| commitment 完成/取消/自动关闭导致 `due_commitment` 不再成立 | 失效或 fulfilled 原记录，不创建无意义副本 |

实现约束：
- “升级原记录” 仍必须遵守 `projection_key` 幂等规则
- supersede 时要显式保留旧记录状态，不直接 hard delete
- `due_commitment` 类型默认优先做 derived update，而不是新建 record churn

#### 实施位置
- `src/memory/types.ts`
  - 新增 `AtomicFactRecord` / `ForesightRecord`
- `src/memory/store.ts`
  - 在 layered retrieval 中为 atomic facts / foresight 留插槽
- `src/storage/pg/clawti-memory-pg.ts`
  - DDL、preload、persist、diff
- `src/storage/pg/clawti-engine.ts`
  - projector orchestration、cache invalidation

#### Admin 可见性
新增：
- `GET /admin/memory/atomic-facts`
- `GET /admin/memory/foresight`
- `GET /admin/memory/projection-parity`

先不急着开放 public `/api/v1/memory/*v2` 接口。Phase 3 结束前，`/api/v1/memory/snapshot` 继续保持 legacy shape；如需对外验证 v2，只考虑追加只读 opt-in 视图或 query flag，而不是直接替换现有接口。

#### 验证
- atomic fact record 与源事件可追溯
- foresight 必须可解释，有 evidence
- commitments 行为不被削弱
- layered retrieval 能按不同目标选用不同层

---

### Phase 4 — Optional MemCell / Boundary-Detected Unit

#### 目标
只在确实需要“对话边界单元”时，引入真正意义上的 MemCell。

#### 为什么不是现在做
当前仓库并没有 EverMemOS 那种：
- continuous conversation stream
- boundary detection
- raw memory unit -> episode / foresight / eventlog 的派生链

因此，当前阶段如果硬做 MemCell，很容易变成：
- 名称上像 MemCell
- 语义上其实只是 normalized projection

这会让系统概念越来越乱。

#### 何时再引入
只有在确认需要下面这些能力时，再考虑真正的 MemCell：
- boundary-aware replay
- scene-level explainability
- 从 journal 重建多个派生层时，需要稳定的“中间原始记忆单元”
- 对话片段级别的审计与重投影

#### 如果后续引入
再新增：
- `clawti.alan_memory_mem_cells`
- `clawti.alan_private_memory_mem_cells`

但这时的 MemCell 必须满足：
- 来源是 boundary-detected raw unit
- 不是从 legacy snapshot 直接投影出来的假 MemCell

## Critical Files To Modify

### 核心类型与本地 structured store
- `src/memory/types.ts`
- `src/memory/store.ts`

### PG 结构化 memory / snapshot / diff / preload
- `src/storage/pg/clawti-memory-pg.ts`

### scope 解析、缓存、运行时读取入口
- `src/storage/pg/clawti-engine.ts`

### turn pipeline 与 prompt 取 memory 的接缝
- `src/coordinator/pipeline.ts`
- `src/coordinator/prompt-assembler.ts`

### 对外与 admin 观察接口
- `src/server/routes/api-v1.ts`
- `src/server/routes/admin.ts`

### 预计还会新增/调整
- `migrations/*.sql`
- `src/storage/pg/__tests__/*`
- `src/action/__tests__/memory.test.ts`
- memory/admin route tests

## Risks

### 1. Projection drift
journal、atomic facts、foresight、legacy snapshot 之间可能漂移。

缓解：
- projection watermark
- replay tests
- parity endpoint
- 幂等 projector

### 2. Private/public DDL 不一致
当前 PG runtime 已有 shared/private 双套 structured table，V2 也必须严格复制此模式。

缓解：
- 在 `clawti-memory-pg.ts` 中统一 DDL guard
- 为 private scope 加专门测试

### 3. Prompt 膨胀
layered retrieval 容易让 L3 超预算。

缓解：
- 每层单独 budget
- 单一格式化出口统一裁剪
- atomic facts 默认严格限量
- evidence 默认不进用户 prompt

### 4. Foresight 幻觉化
未来导向 memory 如果过度推理，会污染角色状态。

缓解：
- 只允许 explicit / high-confidence
- 必须带 evidence + confidence + validity window
- 加过期与 dismiss 机制

### 5. Cache 失效不一致
当前 engine 已有 structured memory cache，V2 后如果不带 watermark/version，会读脏数据。

缓解：
- 缓存 key 绑定 latest journal seq 或 projection watermark
- rebuild/replay 后主动失效

### 6. 文件态 scope 遗留问题
文档已指出 `IMPULSE.md` / `emotion_state.md` 存在多用户竞写风险。

缓解：
- 本次 plan 把“runtime file state 统一 scope”纳入配套项
- 至少保证新增 V2 memory/cache 文件不再走全局路径

### 7. commitments 被错误边缘化
如果把 commitments 误当成纯兼容投影，会破坏提醒和 auto-close 行为。

缓解：
- 明确 commitments 为 operational store
- foresight 只与其联动，不替代它

### 8. Query-blind Layered retrieval
如果 `LayeredMemoryContext` 不显式接收 `query_text`，那么 lexical overlap / tags overlap 会退化成伪能力，导致设计目标与实际行为不一致。

缓解：
- `query_text` 作为 selector 显式输入
- pipeline/admin parity 都必须显式提供 query text
- query 缺失时明确降级为 recency/salience-only 模式

### 9. Parity comparison 污染 recall metadata
如果 parity/debug 直接复用带副作用的旧读取路径，会在比较时修改 `last_recalled_at`，导致比较结果不稳定。

缓解：
- parity 统一走 non-mutating snapshot
- old/new formatter 都基于只读输入
- 真实 prompt path 与 parity/debug path 明确分开

### 10. Data Retention / Archive Pressure
PG-only 架构下引入 append-only `memory_turn_journal` 后，数据保留策略不能完全后置到实现末期。

缓解：
- **Phase 1-3 暂不做物理清理**，保证 replay / parity / rebuild 可用
- 但必须在 schema 和运维设计上预留 archive / prune hook
- retention policy 后续可独立落地，但 journal / atomic facts / foresight 表都应预留按时间或 scope 分段归档的能力
- 不允许在没有 archive/prune 预案的情况下，把 journal 无限制增长当作默认长期状态

### 11. Performance Budget
为避免 V2 在实现时退化成无限制扫描或高延迟路径，先定义最小性能预算：

- **journal append**：应保持轻量，不允许引入阻塞主聊天的重型同步逻辑
- **selector complexity**：单次 query-aware layered selection 必须基于有限 sources / 窗口，不允许无上限扫描整个 scope 的历史记录
- **formatter cost**：formatter 只做 budget 裁剪与文本拼接，不承担重排序或 DB 访问
- **parity endpoint**：不得执行全量 scope 深扫；必须基于受控 limits、只读 snapshot 与显式 query text
- **projector catch-up**：单次 catch-up / replay 应有批量上限，避免长事务或无界 replay 阻塞运行态
- **token budget**：每层都必须有独立 budget，并保证 atomic facts / evidence tail 不挤爆 L3
- **fallback budget**：当 layered path 降级到 legacy formatter 时，不能额外再跑一遍昂贵 projector / selector 路径

这些预算在实现阶段可以细化成具体数值，但设计阶段必须先把“有限窗口、有限批次、有限 token、有限副作用”作为硬约束。

### Phase Exit Gates

#### Phase 1 Exit Gates
- `memory_turn_journal` 双写稳定，且不破坏现有 `alan_memory` fallback
- `journal_seq` 在同一 scope 内单调、可重放
- commitments public/admin route 的 `user_id` thread-through 已修正，不再退回 shared scope
- journal append failure 不会阻塞主聊天，但会正确标记 parity/journaling 状态不可作为 green baseline

#### Phase 2 Exit Gates
- `LayeredMemorySelectorSources` / selector / formatter 边界落地，且 selector 不直接访问 DB
- query-aware ranking 已实际使用 `query_text`，不是名义支持
- parity/debug 全程只读，不污染 `last_recalled_at` 或 derived rows
- layered formatter 可以通过 feature flag 回退到 legacy formatter

#### Phase 3 Exit Gates
- atomic facts projector 在 replay 下无重复漂移，`projection_key` 幂等成立
- foresight update/supersede 规则通过 fixture 验证
- `due_commitment` 派生规则不削弱 commitments 的运行态行为
- layered retrieval 能稳定接入 atomic facts / foresight 且 token budget 可控

#### Phase 4 Exit Gates
- canary scope 下 parity mismatch 维持在可接受范围
- journaling / projector / selector / formatter fallback 都经过验证
- public 只读 opt-in 视图如启用，不影响 legacy snapshot contract
- 仅在 boundary-detected raw unit 需求真实存在时，才允许立项 MemCell 实现

## Verification Plan

### Unit Tests
- journal append / replay 幂等性
- `journal_seq` 单调性与按 scope 重放顺序
- atomic fact projector 幂等性
- deterministic `projection_key` / `foresight_key` upsert 规则
- foresight 生命周期：open / fulfilled / expired / dismissed
- layered ranking 逻辑
- query-aware ranking 逻辑，显式依赖 `query_text`
- scope key resolution
- cache invalidation by watermark/latest_event_id
- commitment 行为保持不变
- parity 路径无副作用

### Integration Tests
- shared/private scope isolation
- journal -> replay -> derived records -> parity
- preload + cache
- commitments 自动关闭 / reminder 不回归
- commitments public/admin route 的 `user_id` thread-through 不退回 shared scope
- admin route 返回结构正确

### Prompt Regression
建立 golden conversation fixtures，覆盖：
- stable facts recall
- episodic recall
- due commitments
- affective continuity
- private user isolation
- precise factual recall
- future follow-up recall

对比：
- 当前只读 legacy formatter 输出
- 新 `getLayeredMemoryContext()` + `formatLayeredMemoryContext()`

### Rollout Table

| Phase | Public API | Admin API | Default Prompt Path |
|---|---|---|---|
| 1 | unchanged | journal / projection-state | legacy formatter |
| 2 | unchanged | layers / parity | legacy or feature-flagged layered formatter |
| 3 | unchanged | atomic-facts / foresight / projection-parity | feature-flagged layered formatter |
| 4 | optional read-only v2 view | full admin toolset | layered formatter |

### Rollout Matrix
- **Phase 1-3**：public routes 保持不变；新增能力只通过 admin-only surfaces 暴露
- **Phase 3.5（可选）**：如需对外验证 V2，仅增加只读 opt-in 视图或 query flag，不替换现有 `/api/v1/memory/snapshot`
- **Phase 4**：只有在 parity、token budget、commitment regression 全部通过后，才考虑公开 V2 只读视图或切换默认读取路径

### Fallback Policy
- **prompt fallback**：layered selector / formatter 出错时，真实聊天路径必须退回 legacy formatter，不阻塞主聊天
- **projection fallback**：atomic fact / foresight projector 出错时，不阻塞主聊天；写入 `projection_state.status=error` 与 `last_error`，并停止把该 projector 的 parity 结果视为可信基线
- **journal fallback**：journal append 失败时，主聊天可继续，但必须记录 error metric / audit log，并阻止把该 scope 的 journaling/parity 状态标记为 green
- **parity fallback**：parity/debug 任一路径出错时，返回可诊断错误，不允许降级为带副作用的真实 prompt path

### Rollout Verification
- feature flag shadow mode
- parity dashboard / admin endpoint
- per-scope canary
- fallback to v1 snapshot formatter
- parity compare 过程中不得写入 recall metadata 或 derived rows

## Execution Order

1. 为 `memory_turn_journal` / `projection_state` 设计并落 migration
2. 先补齐 commitments public/admin route 的 `user_id` thread-through 与 scope-safe engine path
3. 在 PG engine 中加 journal append、`journal_seq` 生成与 scope-safe queue 化写入
4. 增加 admin journal/projection visibility
5. 在 store/engine 中实现 query-aware `LayeredMemoryContext` 与 formatter
6. 建立 side-effect-free parity / regression fixtures
7. 用 feature flag 在 pipeline 中灰度启用 layered formatter
8. 新增 `atomic_fact_records` schema、`projection_key` 合约与 projector
9. 新增 `foresight_records` schema、validity window 字段与 conservative projector
10. 在 layered retrieval 中接入 atomic facts / foresight
11. 评估是否真的需要 boundary-detected MemCell；若无必要，不强行引入

## Recommended Reuse

优先复用现有实现，不另起炉灶：
- `StructuredMemoryStore.ingest()`：`src/memory/store.ts:62`
- `ingestTagged()`：`src/memory/store.ts:542`
- `getStructuredSnapshot()`：`src/memory/store.ts:453`
- `getPromptContext()`：真实 prompt path 中继续作为兼容外观
- `ClawtiStructuredMemoryPgStore` 的 preload/persist/diff 流程：`src/storage/pg/clawti-memory-pg.ts`
- scope 解析与 runtime cache：`src/storage/pg/clawti-engine.ts`
- 现有 API scope resolve 模式：`src/server/routes/api-v1.ts`

## Summary

修订后的方案不再把“原始事件流”误叫成 EventLog，也不再把“从 legacy 结构化记忆投影出的记录”误叫成 MemCell。

它的核心顺序变为：
- 用 **Memory Turn Journal** 建立可回放基座
- 先做 **query-aware LayeredMemoryContext**，升级当前最稳定的 prompt 接缝
- 再加 **Atomic Fact Records** 与 **Foresight Records**，补齐精确 recall 与未来事项能力
- 最后再决定是否需要真正的 **MemCell / boundary-detected raw unit**

同时：
- `commitments` 继续保留为一等 operational store，不降格为兼容投影
- parity/debug 保持只读，不污染 recall metadata
- selector / formatter 与 PG journal/projector orchestration 保持清晰边界，即使未来完全切到 PG-only 也不例外

这样更贴合当前仓库现状，也更适合作为后续可讨论、可灰度、可回退的 Memory V2 路线图。

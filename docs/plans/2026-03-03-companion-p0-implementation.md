# Companion P0 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在 1 周内打通 Alan 陪伴主链路（social action、角色阈值、主动调度续航、陪伴模式质量守卫），确保“用户沉默时角色仍能主动、亲密表达不被过度压制”。

**Architecture:** 采用最小增量改造：不重写 pipeline，直接修复已定位断链点；通过类型和配置小扩展引入 `companion` 风格档位；使用现有 e2e harness 验证调度链路。任务顺序遵循“先断链、再体验”，其中 P0-1/P0-2/P0-3 可以并行，P0-4 依赖 P0-1 稳定后推进。

**Tech Stack:** TypeScript, Vitest, Node fetch mock/SSE mock, existing Alan pipeline + scheduler.

---

## Execution Context

### Worktree Mapping

1. `WS-A1` (P0-1 + P0-2): `/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p0-chain-fixes`
2. `WS-A2` (P0-3): `/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p0-chain-fixes`（同分支串行提交，或单独临时分支）
3. `WS-A3` (P0-4): `/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p0-chain-fixes`

### Global Constraints

1. 只在 `feat/companion-p0-chain-fixes` 开发。
2. 每个任务必须先补失败测试，再改实现。
3. 每个任务单独 commit，便于回滚。

---

### Task 1: P0-1 修复 `social_actions` 穿透断链

**Files:**
- Modify: `src/coordinator/system1/client.ts`
- Modify: `src/coordinator/system1/__tests__/system1.test.ts`
- Verify: `src/coordinator/system1/__tests__/system1-social.test.ts`

**Step 1: Write the failing test**

在 `system1.test.ts` 的 `sanitizeOutput` 测试组新增用例，断言 sanitize 后保留 `social_actions`：

```ts
it('preserves social_actions when present', () => {
  const raw = {
    event_classification: { type: 'social', importance: 0.6 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
    social_actions: { should_post: true, post_content: 'miss you', post_mood: 'longing' },
  };
  const result = sanitizeOutput(raw);
  expect(result.social_actions?.should_post).toBe(true);
  expect(result.social_actions?.post_content).toBe('miss you');
});
```

**Step 2: Run test to verify it fails**

Run: `npm run test -- src/coordinator/system1/__tests__/system1.test.ts`
Expected: FAIL，报 `social_actions` 为 `undefined`。

**Step 3: Write minimal implementation**

在 `sanitizeOutput()` 的 `return` 对象中增加 `social_actions` 安全提取（布尔与字符串字段过滤）。

```ts
const sa = (raw.social_actions ?? {}) as Record<string, unknown>;
// ...
social_actions: typeof raw.social_actions === 'object' && raw.social_actions !== null
  ? {
      should_post: typeof sa.should_post === 'boolean' ? sa.should_post : undefined,
      post_content: typeof sa.post_content === 'string' ? sa.post_content : undefined,
      post_mood: typeof sa.post_mood === 'string' ? sa.post_mood : undefined,
      should_react: typeof sa.should_react === 'boolean' ? sa.should_react : undefined,
      react_target: typeof sa.react_target === 'string' ? sa.react_target : undefined,
      react_type: sa.react_type === 'like' || sa.react_type === 'comment' ? sa.react_type : undefined,
      react_content: typeof sa.react_content === 'string' ? sa.react_content : undefined,
    }
  : undefined,
```

**Step 4: Run tests to verify pass**

Run: `npm run test -- src/coordinator/system1/__tests__/system1.test.ts src/coordinator/system1/__tests__/system1-social.test.ts`
Expected: PASS。

**Step 5: Commit**

```bash
git add src/coordinator/system1/client.ts src/coordinator/system1/__tests__/system1.test.ts
git commit -m "fix: preserve social_actions in system1 sanitize output"
```

---

### Task 2: P0-2 接入角色级 `fire_threshold`

**Files:**
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/__tests__/integration.test.ts`

**Step 1: Write the failing test**

在 `integration.test.ts` 新增用例：当 `internal/extensions.json` 中存在 `behavioral_engine.thresholds.fire = 0.9` 且全局阈值 `0.5` 时，`result.impulse.fire_threshold` 应为 `0.9`。

测试关键准备：

```ts
fs.writeFileSync(
  path.join(tmpDir, 'internal', 'extensions.json'),
  JSON.stringify({ behavioral_engine: { thresholds: { fire: 0.9 } } }, null, 2),
  'utf-8',
);
```

**Step 2: Run test to verify it fails**

Run: `npm run test -- src/__tests__/integration.test.ts`
Expected: FAIL，实际仍使用全局 `fire_threshold`。

**Step 3: Write minimal implementation**

在 `pipeline.ts` 的 impulse 计算处替换：

```ts
fireThreshold: behavioralConfig?.thresholds?.fire ?? this.config.fire_threshold,
```

**Step 4: Run test to verify pass**

Run: `npm run test -- src/__tests__/integration.test.ts`
Expected: PASS，且旧用例不回归。

**Step 5: Commit**

```bash
git add src/coordinator/pipeline.ts src/__tests__/integration.test.ts
git commit -m "fix: honor behavioral_engine fire threshold in impulse calculation"
```

---

### Task 3: P0-3 修复 proactive 空窗期续调

**Files:**
- Modify: `src/server/engine.ts`
- Modify: `src/__tests__/e2e-proactive-lifecycle.test.ts`

**Step 1: Write the failing test**

在 `e2e-proactive-lifecycle.test.ts` 新增用例：事件轮询持续为空数组时，连续两个调度周期都应触发 heartbeat，且每个周期后都重新计算下一次 `lastScheduledMs`。

用例要点：

1. `installMocks({ socialEvents: [] })`
2. `vi.useFakeTimers()`
3. 推进 `firstInterval + secondInterval + buffer`
4. 断言 `heartbeatCalls.length >= 2`

**Step 2: Run test to verify it fails**

Run: `npm run test -- src/__tests__/e2e-proactive-lifecycle.test.ts`
Expected: FAIL，空窗情况下只有首次调度。

**Step 3: Write minimal implementation**

在 `startProactiveScheduler()` 的 `tick` 内：

1. 增加 `let ranPipeline = false;`
2. 有 mapped social event 并执行 `run()` 时置 `true`
3. `tick` 末尾改为 `if (!ranPipeline) { ...reschedule(...) }`
4. 移除 `if (!this.proactiveScheduler?.lastScheduledMs)` 这个条件

示例骨架：

```ts
let ranPipeline = false;
for (const evt of events) {
  const mapped = mapSocialEvent(evt);
  if (mapped) {
    ranPipeline = true;
    await this.run(mapped);
  }
}
if (!ranPipeline) {
  const emotionState = this.emotionStore.read(this.config.workspace_path);
  if (emotionState) {
    this.proactiveScheduler?.reschedule(DEFAULT_IMPULSE, emotionState, 'suppress');
  }
}
```

**Step 4: Run tests to verify pass**

Run: `npm run test -- src/__tests__/e2e-proactive-lifecycle.test.ts src/proactive/__tests__/scheduler.test.ts`
Expected: PASS。

**Step 5: Commit**

```bash
git add src/server/engine.ts src/__tests__/e2e-proactive-lifecycle.test.ts
git commit -m "fix: keep proactive scheduler alive during no-event idle windows"
```

---

### Task 4: P0-4 陪伴模式质量守卫降压（`output_style=companion`）

**Files:**
- Modify: `src/types/actions.ts`
- Modify: `src/server/config.ts`
- Modify: `src/coordinator/prompt-assembler.ts`
- Modify: `src/coordinator/__tests__/assembler-quality.test.ts`
- Modify: `src/coordinator/pipeline.ts`
- Modify: `src/quality/guards.ts`
- Modify: `src/quality/__tests__/guards.test.ts`
- Modify: `src/quality/banned-words.ts`
- Modify: `src/quality/__tests__/banned-words.test.ts`

**Step 1: Write failing tests first**

1. `assembler-quality.test.ts` 新增：`outputStyle='companion'` 时不注入 `LITERARY_BASE`，但保留基础系统提示。
2. `guards.test.ts` 新增：`getGuardText(..., profile='companion')` 默认不启用 `anti_possessive`。
3. `banned-words.test.ts` 新增：`getBannedWordText(language, 'companion')` 只返回 absolute ban，不包含 cautious 部分。

**Step 2: Run tests to verify they fail**

Run: `npm run test -- src/coordinator/__tests__/assembler-quality.test.ts src/quality/__tests__/guards.test.ts src/quality/__tests__/banned-words.test.ts`
Expected: FAIL（新 profile 与新 style 未实现）。

**Step 3: Implement minimal companion mode**

1. 扩展类型：`output_style` 增加 `'companion'`。
2. `prompt-assembler`：仅 `default` 注入 `LITERARY_BASE` 与 writingDirective；`casual/companion` 不注入。
3. `guards.ts`：`getGuardText(language, disabledGuards?, profile='default')`，当 `profile='companion'` 时自动禁用 `anti_possessive`。
4. `banned-words.ts`：`getBannedWordText(language, profile='default')`，`companion` 仅输出 absolute ban 指引。
5. `pipeline.ts`：根据 `resolvedOutputStyle` 选择 guard/banned profile。

**Step 4: Run targeted tests**

Run: `npm run test -- src/coordinator/__tests__/assembler-quality.test.ts src/quality/__tests__/guards.test.ts src/quality/__tests__/banned-words.test.ts src/__tests__/integration.test.ts`
Expected: PASS。

**Step 5: Commit**

```bash
git add src/types/actions.ts src/server/config.ts src/coordinator/prompt-assembler.ts src/coordinator/__tests__/assembler-quality.test.ts src/coordinator/pipeline.ts src/quality/guards.ts src/quality/__tests__/guards.test.ts src/quality/banned-words.ts src/quality/__tests__/banned-words.test.ts
git commit -m "feat: add companion output style with relaxed guard and banned-word profiles"
```

---

### Task 5: P0 回归门禁与发布准备

**Files:**
- Modify: `docs/companion-improvement-prd-v2.md`（仅更新 P0 状态）
- Create: `docs/companion-p0-verification-checklist.md`

**Step 1: Create verification checklist**

写明必须通过的命令集：

```bash
npm run test -- src/coordinator/system1/__tests__/system1.test.ts src/coordinator/system1/__tests__/system1-social.test.ts
npm run test -- src/__tests__/integration.test.ts
npm run test -- src/__tests__/e2e-proactive-lifecycle.test.ts src/proactive/__tests__/scheduler.test.ts
npm run test -- src/coordinator/__tests__/assembler-quality.test.ts src/quality/__tests__/guards.test.ts src/quality/__tests__/banned-words.test.ts
```

**Step 2: Run full P0 verification**

Run: `npm run test`
Expected: 全绿或仅已知与 P0 无关的历史失败（需记录）。

**Step 3: Commit docs**

```bash
git add docs/companion-improvement-prd-v2.md docs/companion-p0-verification-checklist.md docs/plans/2026-03-03-companion-p0-implementation.md
git commit -m "docs: add companion p0 implementation and verification plan"
```

---

## Dependency Graph

1. Task 1、Task 2、Task 3 可并行。
2. Task 4 建议在 Task 1 合并后执行（减少 S1/pipeline 上下文冲突）。
3. Task 5 必须最后执行。

---

## Exit Criteria (P0 Done)

1. `social_actions` 从 S1 到 action list 全链路可用并有测试。
2. `behavioral_engine.thresholds.fire` 对决策阈值生效。
3. proactive 在无事件空窗期持续续调。
4. `output_style=companion` 可产出更亲密但仍安全的表达。
5. P0 门禁测试通过并有可复现实验命令。

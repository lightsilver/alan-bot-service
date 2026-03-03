# Companion P0 Verification Checklist

> 日期：2026-03-03

## 1. 链路修复验证

1. `npm run test -- src/coordinator/system1/__tests__/system1.test.ts src/coordinator/system1/__tests__/system1-social.test.ts`
2. `npm run test -- src/__tests__/integration.test.ts`
3. `npm run test -- src/__tests__/e2e-proactive-lifecycle.test.ts src/proactive/__tests__/scheduler.test.ts`
4. `npm run test -- src/coordinator/__tests__/assembler-quality.test.ts src/quality/__tests__/guards.test.ts src/quality/__tests__/banned-words.test.ts`

## 2. 全量回归

1. `npm run test`
2. 若有失败，区分：
   - 与 P0 直接相关：必须修复后再合并
   - 与 P0 无关的历史失败：记录在 PR 说明并附错误日志

## 3. 手动体验验证

1. `output_style=companion` 时，亲密表达自然度应高于 `default`。
2. 用户空窗期（无消息、无社交事件）中，主动调度仍持续触发 heartbeat。
3. 角色卡阈值不同的两个角色，对同样输入的 `reply/suppress/hesitate` 分布明显不同。

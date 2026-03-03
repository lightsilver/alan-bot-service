# Alan 并行 Worktree 组织图（Companion v1）

> 日期：2026-03-03  
> 目标：支撑 P0/P1/P2 三流并行开发，减少互相阻塞

---

## 1. 总体原则

1. 每条工作流一个独立 branch + worktree。
2. 不在主工作区直接开发跨流功能。
3. 共享契约变更先提 RFC（`System1Output` / `EmotionSnapshot` / `Action`）。

---

## 2. Worktree 目录与分支

1. `feat/companion-p0-chain-fixes`  
   路径：`/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p0-chain-fixes`  
   负责：断链修复、阈值接入、scheduler 空窗续调、guard profile 分层

2. `feat/companion-p1-proactive-core`  
   路径：`/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p1-proactive-core`  
   负责：custom_deltas 正式接入、主动触发器重构、陪伴评估体系

3. `feat/companion-p2-memory-life-frontend`  
   路径：`/media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p2-memory-life-frontend`  
   负责：结构化记忆、角色自主生活、前端陪伴信号闭环

---

## 3. 建议协作方式

1. WS-A（P0）先合并，提供稳定契约给 WS-B/WS-C。
2. WS-B 如需新增字段，先在 `types` 发起契约 PR，再做实现。
3. WS-C 仅消费稳定事件流，避免改写 P0/P1 决策主链。

---

## 4. 常用命令

```bash
# 查看所有工作树
git -C /media/jehuty/4A20C54820C53BA7/openclawVPS/alan worktree list

# 进入 P0 工作树
cd /media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p0-chain-fixes

# 进入 P1 工作树
cd /media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p1-proactive-core

# 进入 P2 工作树
cd /media/jehuty/4A20C54820C53BA7/openclawVPS/worktrees/alan/companion-p2-memory-life-frontend
```

---

## 5. 门禁建议

1. 每个流至少维护一个本流 e2e 用例。
2. 合并前执行：`npm run test` + 关键路径回归。
3. 若涉及 `engine.ts` 与 `pipeline.ts` 同时改动，必须跨流联调。

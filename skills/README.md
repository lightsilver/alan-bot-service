# Project Skills

这些 skills 是当前仓库内可推送、可审阅、可复用的项目知识包。

目的:

1. 把 `soulvai2` 主产品链和 `AlanBotEngine` 内核约束放进仓库
2. 避免知识只留在 `~/.agents/skills`、`~/.codex/skills`、`~/.claude/skills`
3. 给后续开发、回归、联调提供可版本化的操作说明

当前保留的类别:

- 内核约束:
  - `alan-kernel-boundary`
  - `domain-policy-first`
  - `control-plane-bootstrap-parity`
  - `alan-trace-contract`
- 产品链诊断与数据修复:
  - `chat-test-code-read`
  - `soulvai2-regression-users`
  - `soulvai2-card-profile-bootstrap`
- 从旧 Claude skills 吸收并按当前项目重写:
  - `start-services`
  - `eval-harness`
  - `verify-e2e`

当前推荐阅读顺序:

1. `AGENTS.md`
2. `skills/`
3. `docs/INTEGRATION-GUIDE.md`
4. `docs/ARCHITECTURE.md`
5. `docs/DEVELOPMENT-PLAN.md`
6. `docs/API-REFERENCE.md`

说明:

1. 这些 repo skills 是当前项目的可推送事实源。
2. 本机目录下的旧 skills 可以继续存在，但不再视为唯一事实源。
3. 旧 Claude/Codex skills 里只有与当前单 app + `soulvai2` 主链直接相关的部分被吸收入仓库。
4. `AlanBotEngine` 的 canonical 模块入口是 `src/storage/pg/alan-bot-engine.ts`。
5. 根目录 `skills-lock.json` 现在记录 repo skills 的 ownership / source / hash 元数据，供 wrapper-side registry 和审计使用。
6. workspace-local skills 只允许作为 debug / research / operator support 层辅助能力；它们不是 Alan kernel canonical truth，也不能直接变成 planner / delivery 语义。
5. 发布前的推荐 gate 是:

```bash
npm run verify:soulvai2:release-gate
npm run verify:soulvai2:dual-user-live-proof
```

# Repo Agent Guidance

这个仓库的可推送 agent 约束，以 repo 内 `skills/` 为准。

## Canonical Sources

1. 项目主约束、回归步骤、联调知识，优先看:
   - `skills/`
   - `docs/INTEGRATION-GUIDE.md`
   - `docs/ARCHITECTURE.md`
   - `docs/DEVELOPMENT-PLAN.md`
   - `docs/API-REFERENCE.md`
2. 本机目录下的旧 `~/.agents/skills`、`~/.codex/skills`、`~/.claude/skills` 可以继续存在，
   但默认只当历史参考，不当仓库事实源。

## soulvai2 Scope

当前主产品链是 `soulvai2`。

- 共享行为内核: `Alan behavior kernel`
- 当前 PG 产品适配器: `src/storage/pg/alan-bot-engine.ts`
- legacy export name: `ClawtiEngine`

如果文档或代码把 `AlanBotEngine` 写成与 Alan 平级的“另一个架构内核”，这是错误口径。

## Domain Bootstrap Rule

`soulvai2` 的 canonical domain source:

1. `alan_profile.preset.runtime_domain_profile`
2. mirror only: `vibe_agent.metadata.domain_profile`

运行时如果发现 mirror 缺失，可以回写 mirror；
如果 canonical 缺失，允许以 `companion_safe` 补齐 reviewed 卡，但长期应优先写 canonical 字段。

## Release Gate

发布前至少执行:

```bash
npm run verify:soulvai2:release-gate
```

这个 gate 当前会遍历最近 14 张活跃且 profile 完整的 `soulvai2` 卡，验证:

- `IDENTITY.md`
- `SOUL.md`
- `internal/card-data.json`
- `internal/preset.json`
- resolved domain

## Current Freeze

最近一段时间，以下范围不作为主收敛目标:

- `/api/v1`
- legacy `/soulvai/*`
- Alan fallback 面的全面清理

除非用户明确恢复这些范围，否则优先只收 `soulvai2` 主链。

## Alan Debug Protocol

Use the Alan Debug Protocol whenever the user asks about any of the following:

- prompt assembly or prompt stitching
- parameter propagation across Alan modules
- module health, module status, or module-by-module diagnosis
- trace-based behavior debugging
- why Alan produced a specific behavioral outcome

### Mode Selection Order

Choose the narrowest useful mode first:

1. `S1 audit` - for System 1 prompt assembly, S1 outputs, and S1 engineering attribution
2. `S2 audit` - for System 2 layer assembly, S2 outputs, and reply-generation diagnosis
3. `full-chain debug` - for cross-module flow, handoff, and degradation diagnosis

Escalate to a broader mode only if the narrower mode is insufficient.

### Command Preference

Prefer stable repo entrypoints over raw HTTP or ad-hoc script paths.

Recommended command family:

- `npm run debug:s1:layered -- --target-file <file> "message"` for new live S1 runs
- `npm run audit:s1 -- "message"` when preflight is already handled
- `npm run audit:s1:trace -- <trace_id>` for existing traces
- future protocol commands in the same family as they are added

### Reporting Rule

Return structured reports with warnings and degraded-state notes when fields are missing. Do not silently skip missing protocol data.

### Workflow Doc

For the full protocol, read:

- `docs/debug/workflows/alan-debug-protocol.md`

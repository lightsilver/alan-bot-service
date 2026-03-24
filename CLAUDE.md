# Alan Bot Service — Agent Instructions

## Git 协作规范（必读）

### 开始工作前 — 必须同步远端

**每次开始任何开发任务之前，必须执行以下操作：**

```bash
git fetch origin
git log --oneline HEAD..origin/main  # 检查远端是否有新提交
```

- 如果有新提交，**先合并再开发**：
  ```bash
  git pull origin main
  ```
- 如果本地有未提交的修改且 pull 冲突，用 stash：
  ```bash
  git stash
  git pull origin main
  git stash pop
  # 解决冲突（如有）
  ```
- **绝对不要**基于过时的代码开发。这会导致部署时冲突、功能丢失、重复劳动。

### 提交和推送

```bash
git add <具体文件>          # 不要用 git add -A，逐个添加
git commit -m "feat: 描述"  # 有意义的 commit message
git push origin main
```

### 部署到生产

push 到 GitHub 后代码**不会自动上线**。使用部署脚本：

```bash
./deploy.sh --alan
```

部署流程：rsync 同步代码 → npm ci → tsc build → apply SQL migrations → systemd restart → healthcheck。

如需查看状态或日志：

```bash
./deploy.sh --status
./deploy.sh --logs
```

## 项目结构

- **语言**: TypeScript (ESM)
- **构建**: `npm run build` → `tsc` → `dist/`
- **入口**: `dist/server/index.js`
- **端口**: 7090（生产，systemd），7088（本地开发默认）
- **进程管理**: systemd（服务名 `alan-bot`）
- **公开路由**: `POST /soulvai2/chat`, `POST /soulvai2/chat/stream`, `GET /health`, `GET /soulvai2/health`, `GET /api/v1/health`
- **Legacy 路由**: `POST /soulvai/chat`（兼容保留）, `POST /clawti/chat`（兼容）
- **认证**: `x-service-key` header
- **环境变量**: 服务器 `.env.server` 文件，不要提交到 git
- **前端项目**: https://github.com/weykon/soulvai.git (port 3002)

## PG / Schema 约定（强约束）

- **测试环境**：Supabase，database = `soulvai2`
- **生产环境**：PostgreSQL，database = `soulvai2`
- **运行时 canonical schema**：`soulvai2`
- 运行时 SQL **不得**再把 `clawti` 当成默认 schema。
- `clawti.*` 只允许作为历史兼容字符串被重写，不能再作为默认落库目标；如需兼容回滚，只能显式配置 legacy `clawti` schema，并应视为告警状态。
- 任何新代码、新脚本、新测试都必须显式遵循 `soulvai2` schema 约定；如果 schema 配置缺失，安全默认值也必须是 `soulvai2`。
- 测试库中历史遗留的 `clawti` schema 数据不作为迁移目标，也不再作为验收依据；测试与回归只认 `soulvai2` schema 为权威源。

## 存储架构

当前是 **PG + 本地文件混合架构**：

### PG 管理的（source of truth）
- Chat history（canonical: `soulvai2.vibe_message` / `soulvai2.vibe_conversation`）
- Structured memory（canonical: `soulvai2.alan_memory_facts` / `alan_memory_episodes` / `alan_memory_affective_traces` / `alan_memory_commitments`）
- Card data（canonical: `soulvai2.alan_profile` / `soulvai2.alan_profile_locale`）
- World Info（canonical: `soulvai2.alan_wi_entry`，带 locale 支持）
- Config overrides（PG 镜像，默认以 `soulvai2.alan_config_overrides` 为准；S1/S2 模型选择不允许被 runtime override 覆盖）

### 文件管理的（无 PG 替代，丢文件 = 丢状态）
- `IMPULSE.md` — 每轮对话写入，角色内心独白状态
- `emotion_state.md` — 每轮对话写入，情感维度快照
- `MEMORY.md` — memory action 追加写入，原始记忆日志

### 文件做缓存（PG 是源）
- `SOUL.md` — 导入时生成，运行时只读
- `internal/card-data.json` — PG card data 的本地缓存

## 注意事项

- 修改 Pipeline 或 prompt-assembler 后要验证对话质量（不只是编译通过）
- `card-data-pg.ts` 只传 `system_prompt`, `post_history_instructions`, `mes_example`, `character_name` 给 Pipeline — `personality` 和 `scenario` 列目前不生效
- 一个角色可能和多个用户聊天，文件路径需要包含 user 维度隔离（当前 IMPULSE.md / emotion_state.md 存在多用户竞写风险）

# Agent-hand context (auto-managed, do not remove)
@.agent-hand-context.md

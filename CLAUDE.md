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

push 到 GitHub 后代码**不会自动上线**。需要 SSH 到服务器手动部署：

```bash
ssh usa-ny 'cd /root/p/alan-bot-service && git pull origin main && npm run build && pm2 restart alan-bot'
```

如果 `git pull` 报 untracked file 冲突，删掉冲突文件再 pull（pull 会带来正确版本）。

## 项目结构

- **语言**: TypeScript (ESM)
- **构建**: `npm run build` → `tsc` → `dist/`
- **入口**: `dist/server/index.js`
- **端口**: 7088（生产）
- **PM2 进程名**: `alan-bot`
- **公开路由**: `POST /soulvai/chat`, `GET /health`
- **认证**: `x-service-key` header
- **前端项目**: https://github.com/weykon/soulvai.git (port 3002)

## 注意事项

- 环境变量在服务器 `.env` 文件中，不要提交到 git
- 修改 Pipeline 或 prompt-assembler 后要验证对话质量（不只是编译通过）
- `card-data-pg.ts` 只传 `system_prompt`, `post_history_instructions`, `mes_example`, `character_name` 给 Pipeline — `personality` 和 `scenario` 列目前不生效

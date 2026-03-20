# Alan .env.local Consolidation Design

## Goal

把 Alan 引擎本地开发、测试、常用脚本对环境变量的加载方式统一到 repo 根目录 `.env.local`，减少分散的 `--env-file=.env.local`、手工 `source .env.local`、以及脚本各自 fallback 的做法。

## Current Problems

1. 服务默认启动 `pnpm dev` 不会加载 `.env.local`，只有 `dev:local` 会。
2. 多个脚本把 `.env.local` 写在 usage 文案里，或各自手工读取 `.env.local`。
3. 测试里既有直接改 `process.env` 的 isolated case，也有本地上下文逻辑专门 fallback `.env.local`，入口不统一。
4. 用户想找“Alan 的环境变量配置在哪里”时，答案分散在 `package.json`、脚本、测试 helper 和业务代码里。

## Non-Goals

1. 不把 runtime `config.json` / `internal/models.json` / `internal/preset.json` 重构成单一配置系统。
2. 不改变业务代码读取配置的主方式；业务层仍读取 `process.env`。
3. 不移除测试里为了隔离单元行为而直接设置 `process.env` 的场景。

## Recommended Approach

新增一个 repo 内统一的本地 env loader，负责在需要的入口点把 repo 根目录 `.env.local` 注入 `process.env`。随后把以下入口统一接到该 loader：

1. 服务启动入口
2. 主要测试命令
3. 依赖本地 LLM / PG / service key 的常用脚本

业务模块不直接知道 `.env.local` 的存在，只继续读取 `process.env`。这样可以把“配置来源集中”与“运行时消费方式稳定”分开。

## Architecture

### 1. Local Env Loader

新增一个小型工具模块，职责是：

1. 解析 repo 根目录 `.env.local`
2. 仅为当前进程补齐尚未显式设置的环境变量
3. 提供一个统一入口，供服务、测试、脚本复用
4. 在缺少 `.env.local` 时允许安静跳过或显式报错，按调用方场景决定

### 2. Entry Point Integration

统一收口到以下入口：

1. `src/server/index.ts` 或等效服务启动入口，在本地开发/启动时默认加载 `.env.local`
2. `package.json` 中常用 `dev` / `start` / 主要测试脚本，改为使用统一 loader，而不是 `dev:local`
3. 常用 tsx/node 脚本，删掉散落的 `--env-file=.env.local` 约定文案，直接在代码里调用 loader

### 3. Test Strategy

测试分两类：

1. loader/入口集成测试  
验证 `.env.local` 会被统一加载，且不会覆盖已存在的环境变量。
2. 纯单元测试  
继续允许直接改 `process.env`，因为这类测试验证的是业务逻辑优先级，不应依赖 repo 本地文件。

## Source of Truth After Change

本地开发和大多数测试场景下，环境变量的集中编辑入口是 repo 根目录 `.env.local`。

具体配置职责：

1. 数据库连接与 schema：`.env.local`
2. 模型 base URL / model / API key：`.env.local`
3. 运行时阈值、timeout、behavior 开关：`.env.local`
4. runtime overrides / model registry / preset：仍分别在 workspace 文件或 PG 中

## Risks

1. 默认让 `pnpm dev` 加载 `.env.local` 可能改变现有本地习惯。
2. 测试 runner 若全局加载 `.env.local`，可能污染依赖“缺省 env”行为的单测。
3. 不同脚本对“缺少 `.env.local` 是否报错”需求不同，必须分层处理。

## Mitigations

1. loader 采用“仅填充未设置变量”的策略，保留 shell 显式导出的优先级。
2. 全局测试入口只在需要的命令里加载，避免影响纯单元测试。
3. loader 提供 `required` 选项，只让少数依赖本地凭据的脚本强制要求 `.env.local`。

## Validation

验证完成标准：

1. `pnpm dev` 无需 `dev:local` 也会读取 `.env.local`
2. 主要测试/脚本无需单独声明 `--env-file=.env.local`
3. `.env.local.example` 列出 Alan 本地开发和测试常用变量
4. 相关测试覆盖 env 文件加载、优先级和缺省行为

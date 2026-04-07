# LangAlpha Harness Adoption Checklist

Date: 2026-04-07

Purpose:
- 只保留值得吸收、且对 `alan-bot-service` 边界安全的事项。
- 每一项都尽量做成可独立执行的任务，适合后续按 `subagent-driven-development` 方式逐项派发。

Boundary Rules:
- 默认只改 `wrapper / adapter / prompt assembly / dashboard / tooling / runtime config`，不把 LangAlpha 的产品壳逻辑直接抬成 Alan kernel 语义。
- 任何涉及聊天执行、delivery、trace、simulate、replay 的落地，都必须保持现有 glass-box trace contract。
- 任何涉及产品架构表述的改动，都必须保持 `Alan behavior kernel > product adapter > fallback/admin host` 的边界。

## Checklist

| ID | Task | 吸收点 | 建议落点 | 完成定义 |
| --- | --- | --- | --- | --- |
| A1 | 引入 prompt block layering 与 cache breakpoint | 吸收 LangAlpha 把静态 system prompt、skills manifest、workspace context、runtime context 拆成稳定 block 的做法 | `soulvai2` / `api-v1` 的 prompt assembler 或 wrapper-side middleware | system prompt 能稳定拆成静态前缀和动态后缀；时间、用户态、临时 overlay 不再污染可缓存前缀 |
| A2 | 拆分动态 runtime context 注入 | 吸收 LangAlpha 的 `RuntimeContextMiddleware` 思路，把 `current_time`、用户态、会话态从静态模板里移出去 | product adapter / prompt middleware | 动态字段有独立注入层；静态 prompt 模板不再混入高频变化内容 |
| A3 | 为 prompt 组装顺序补契约测试 | 吸收 LangAlpha 对 middleware 顺序和 cache breakpoint 的结构性测试方式 | `src/` 下 prompt assembly、route adapter、display segment contract 测试 | 有明确测试覆盖 block 顺序、segment source、fallback source、runtime overlay 注入点 |
| A4 | 建立 wrapper-side skills registry 和 `skills-lock.json` | 吸收 LangAlpha 的 skills discovery、ownership、hash、lock 思路 | repo skills、runtime materialization、workspace sync 层 | skills 有统一 registry；支持版本/hash/owner 记录；materialize 时不再靠隐式约定 |
| A5 | 定义 workspace-local skills 的发现与同步规则 | 吸收 LangAlpha 的 platform skill + user skill 共存模型 | workspace materialization、debug/copilot/research 壳 | repo skills 与 workspace skills 可以共存；同步/剪枝/升级有明确规则和测试 |
| A6 | 做 wrapper-only 的工作台记忆文件 | 吸收 LangAlpha 的 `agent.md` 工作台记忆，但只用于 debug/research/admin/copilot 壳，不进入 Alan 主 kernel 真源 | `test-workspace`、debug tools、operator/copilot 工作流 | 能保存调试结论、任务索引、文件索引；不替代 PG canonical truth；不改写 kernel 语义 |
| A7 | 引入 provider manifest / capability catalog | 吸收 LangAlpha 的 provider manifest、flatten、capability/fallback 目录 | host config、LLM adapter、dashboard/provider settings | provider、model、能力、fallback、access type 有统一清单；避免只靠散落 env 判断 |
| A8 | 统一 usage / cache / fallback 计量 | 吸收 LangAlpha 对 Anthropic cache、fallback、provider usage 的显式归因做法 | usage accounting、LLM adapter、tracking | token usage、cache hit、fallback path、provider attribution 有统一出口和测试 |
| A9 | 增强 SSE replay / reconnect 语义 | 吸收 LangAlpha 的 stream buffering、重连一致性、事件顺序修正经验 | dashboard / stream adapter / control-plane transport | 前端重连后能拿到连续事件；顺序、去重、补发语义清楚；不破坏现有 SSE contract |
| A10 | 建立 inline artifact contract | 吸收 LangAlpha 对 web search、chart、file、tool 结果的 inline artifact 表达 | dashboard / tool output projection / detail panel | 搜索结果、文件产物、图表卡片有结构化展示 contract；减少从纯文本二次解析 |
| A11 | 为 sidecar 任务建立声明式 task registry | 吸收 LangAlpha 声明式 subagent registry/compiler 的组织方式，但只放在 research/admin/automation sidecar，不改主聊天链 | debug tools、automation helpers、future sidecar orchestration | sidecar task 定义、工具集、角色 prompt、能力边界可以声明式配置，不再散落在 imperative 分支里 |
| A12 | 增加 capability-gated multimodal / attachment 管线 | 吸收 LangAlpha 的 capability gating 思路，让附件注入和模型能力对齐 | wrapper upload path、dashboard、LLM capability filter | 模型不支持的输入类型不会误注入；支持的类型有稳定的 sanitize / upload / inject 流程 |
| A13 | 增加 wrapper-side runtime config 文件 | 吸收 LangAlpha `agent_config.yaml` 对非模型运行参数的集中管理方式 | non-model runtime knobs、tool config、sandbox/debug config | 非模型参数有集中配置入口；同时保持 S1/S2 模型选择继续 env-authoritative |

## Notes For Subagent-Driven Development

- 每项任务都应独立派发给 fresh implementer subagent。
- 每项任务完成后都先做 spec compliance review，再做 code quality review。
- `A1`、`A2`、`A3`、`A8`、`A9` 涉及运行时与观测面，执行时必须显式检查 trace contract。
- `A4`、`A5`、`A6`、`A11`、`A13` 涉及 harness/product shell，执行时必须显式检查 kernel boundary。

## Source Anchors

- LangAlpha prompt cache / runtime context: `/Users/lightsilver/workspace/LangAlpha/src/ptc_agent/agent/middleware/runtime_context.py`
- LangAlpha workspace context: `/Users/lightsilver/workspace/LangAlpha/src/ptc_agent/agent/middleware/workspace_context.py`
- LangAlpha subagent compiler: `/Users/lightsilver/workspace/LangAlpha/src/ptc_agent/agent/subagents/compiler.py`
- LangAlpha skills discovery / lock: `/Users/lightsilver/workspace/LangAlpha/src/ptc_agent/agent/middleware/skills/discovery.py`
- LangAlpha provider manifest logic: `/Users/lightsilver/workspace/LangAlpha/src/llms/llm.py`
- Alan architecture boundary: `/Users/lightsilver/workspace/alan-bot-service/docs/ARCHITECTURE.md`
- Alan field / overlay status: `/Users/lightsilver/workspace/alan-bot-service/docs/full-path-variable-audit-v4-integrated.md`

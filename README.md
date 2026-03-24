# Alan — Behavioral Engine for AI Characters

Alan is a behavioral engine that adds emotional dynamics, impulse-driven decision-making, and World Info activation to AI character interactions. It sits between the chat frontend and LLM backends, exposing an Anthropic-compatible API.

## Project Structure

```
src/
  action/         Action dispatcher + pluggable adapters (delivery, memory, event bus) + retry queue
  card-import/    ST Card V2 parser (PNG tEXt chunk + JSON) and workspace mapper
  coordinator/    Request pipeline, mutex, prompt assembler, System 1 client + templates
  emotion/        Emotion calculator (6-dimension decay model) + narrative generator
  impulse/        Impulse calculator + behavior decision engine (reply/suppress/hesitate)
  server/         Hono API server — Anthropic-compatible /v1/messages, /health, /debug
  storage/        SQLite (chat history, WI entries), emotion state (Markdown), metrics (JSONL)
  types/          Shared TypeScript types — emotions, actions, triggers, WI, config
  wi-engine/      World Info activation — text scanner, pre-filter, 4-signal scoring
embedding-proxy/  Standalone embedding proxy service (port 8098)
```

## Install

```bash
npm install
cd embedding-proxy && npm install
```

## Run

```bash
npm run dev          # dev server with hot reload (tsx watch)
npm run build        # compile TypeScript
npm start            # run compiled output
```

## Test

```bash
npm test             # vitest run (single pass)
npm run typecheck    # tsc --noEmit
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `ALAN_PORT` | `7088` | API server port |
| `ALAN_WORKSPACE` | `/home/node/.openclaw/workspace` (fallback: `./test-workspace/manual-run` if unwritable) | Workspace directory path |
| `ALAN_WORKSPACE_ROOT` | _(alias of `ALAN_WORKSPACE`)_ | Preferred workspace root env for local/server boot |
| `ALAN_S1_BASE_URL` | `http://127.0.0.1:8080` | System 1 LLM gateway URL |
| `ALAN_S1_MODEL` | `gpt-5.4` | System 1 model name |
| `ALAN_S1_API_FORMAT` | `anthropic` | System 1 API format (`anthropic`  `openai`) |
| `ALAN_S1_API_KEY` | _(empty)_ | System 1 provider API key |
| `ALAN_S1_TIMEOUT_MS` | `20000` | System 1 timeout in ms before degrade fallback |
| `ALAN_S2_BASE_URL` | `http://127.0.0.1:8080` | System 2 LLM gateway URL |
| `ALAN_S2_MODEL` | `gpt-5.4` | System 2 model name |
| `ALAN_S2_API_FORMAT` | `anthropic` | System 2 API format (`anthropic`  `openai`) |
| `ALAN_S2_API_KEY` | _(empty)_ | System 2 provider API key |
| `ALAN_S2_TIMEOUT_MS` | `60000` | Timeout per System 2 attempt before retry/degrade |
| `ALAN_S2_MAX_TOKENS` | `4000` | Max output tokens for System 2 |
| `ALAN_S2_DEGRADE_STYLE` | `legacy` | Degrade style when S2 fails (`legacy`  `kaomoji`) |
| `ALAN_EMBEDDING_URL` | `http://127.0.0.1:8080` | Embedding proxy URL |
| `ALAN_EVENT_BUS_URL` | _(empty)_ | Event Bus / social server URL |
| `ALAN_EVENT_BUS_KEY` | _(empty)_ | Event Bus API key |
| `ALAN_AGENT_ID` | `alan-default` | Agent identifier |
| `ALAN_FIRE_THRESHOLD` | `0.15` | Impulse fire threshold |
| `ALAN_USER_MSG_INCREMENT` | `0.1` | Impulse increment per user message |
| `ALAN_SESSION_TIMEOUT_HOURS` | `4` | Session timeout |
| `ALAN_WI_THRESHOLD` | `0.5` | WI activation threshold |

### Runtime model selection rule

- Current live S1/S2 model selection is **env-authoritative**.
- Change `.env.local` (local) or `.env.server` (server), then **restart** the service.
- Workspace `internal/models.json` and legacy runtime registry entries must not override the live engine's S1/S2 config during startup/hydration.

## Status

Core engine + Debug Console API v1 are implemented and wired end-to-end.
System 1/2 use real upstream LLM adapters with degrade fallback paths.
Social/event-bus integration is optional and enabled when `ALAN_EVENT_BUS_URL` is configured.

## Goal Prompt Guidance Templates

To configure per-goal proactive motivation hints (`prompt_guidance`), see:
- `docs/internal/goals.prompt-guidance.template.json`
- `docs/internal/goals.prompt-guidance.md`

## Debug Tenant Isolation

- Internal APIs (`/api/v1/*`) support lightweight tenant isolation.
- Tenant ID priority:
  1. `x-alan-tenant-id`
  2. `x-alan-client-id`
  3. client IP hash (`x-forwarded-for` / `x-real-ip` / `cf-connecting-ip`)
- Each tenant gets an isolated workspace under:
  - `${ALAN_WORKSPACE}/tenants/<tenant-id>`
- Dashboard API client automatically sends `x-alan-client-id` (browser-persistent UUID).

## One-Click Local Startup

Use the unified local stack script:

```bash
cd /path/to/alan
./scripts/local-stack.sh start
```

Useful commands:

```bash
./scripts/local-stack.sh status
./scripts/local-stack.sh logs alan
./scripts/local-stack.sh stop
```

If you only need backend services (no dashboard):

```bash
./scripts/local-stack.sh start --no-dashboard
```

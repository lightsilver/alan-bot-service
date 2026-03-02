# Alan Debug Console API v1 Examples

Date: 2026-03-02  
Scope: `/api/v1/*` (dashboard + external integrators)

OpenAPI Draft: `docs/debug-console-api-v1-openapi.yaml`

## 1. Common Response Envelope

Success:

```json
{
  "ok": true,
  "data": {}
}
```

Failure:

```json
{
  "ok": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "message is required",
    "details": {}
  }
}
```

## 2. Health

Request:

```bash
curl --silent http://127.0.0.1:7089/api/v1/health
```

Response:

```json
{
  "ok": true,
  "data": {
    "status": "ok",
    "agent_id": "alan-agent",
    "uptime_s": 123
  }
}
```

## 3. Chat Message (Non-stream)

Request:

```bash
curl --silent --request POST \
  --url http://127.0.0.1:7089/api/v1/chat/messages \
  --header 'Content-Type: application/json' \
  --data '{
    "message": "你好，今天怎么样？",
    "trigger": "user_message"
  }'
```

Response:

```json
{
  "ok": true,
  "data": {
    "trace_id": "tr_abc123",
    "decision": "reply",
    "reply": "我今天状态不错。",
    "actions": [{ "type": "reply" }],
    "impulse": {},
    "emotion": {},
    "metrics": {}
  }
}
```

## 4. Chat Message (SSE Stream)

Request:

```bash
curl --no-buffer --request POST \
  --url http://127.0.0.1:7089/api/v1/chat/messages/stream \
  --header 'Content-Type: application/json' \
  --data '{
    "message": "继续说下去",
    "trigger": "user_message"
  }'
```

SSE event shape:

1. `event: start` -> `{"type":"start","trace_id":"...","decision":"reply"}`
2. `event: delta` -> `{"type":"delta","text":"..."}` (may repeat)
3. `event: done` -> `{"type":"done","trace_id":"...","decision":"reply","reply":"...","metrics":{...}}`

## 5. Asset Toggle

Enable worldbook:

```bash
curl --silent --request POST \
  --url http://127.0.0.1:7089/api/v1/worldbooks/<id>/enable
```

Disable preset:

```bash
curl --silent --request POST \
  --url http://127.0.0.1:7089/api/v1/presets/<id>/disable
```

Both are idempotent and return `{ ok: true, data: ... }` when successful.

## 6. Debug Simulate

Request:

```bash
curl --silent --request POST \
  --url http://127.0.0.1:7089/api/v1/debug/simulate \
  --header 'Content-Type: application/json' \
  --data '{
    "trigger": "cron",
    "content": "[manual test] scheduled tick"
  }'
```

Response includes `trace_id`, `decision`, `actions`, `impulse`, `emotion`, and `metrics`.

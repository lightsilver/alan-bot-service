# Clawti Integration for Alan Bot Service

This integration allows clawti to use alan-bot-service as its AI pipeline backend.

## Architecture

### Database Strategy

- **Character data & chat history**: Read from clawti's PostgreSQL database (`clawtipg`)
- **Alan-specific data**: Stored in alan-bot-service's database with `clawti_*` prefix
  - Emotion state: `clawti_emotion_state`
  - Memory: `clawti_memory_facts`, `clawti_memory_episodes`, `clawti_memory_affective_traces`, `clawti_memory_commitments`
  - World Info: `clawti_wi_entry`

### Workspace Key Format

`{userId}_{characterId}` - Used to isolate data per user-character pair

## Setup

### 1. Database Migration

Run the migration to create clawti tables in alan-bot-service database:

```bash
psql $DATABASE_URL -f migrations/001_add_clawti_tables.sql
```

### 2. Environment Variables

Add to alan-bot-service `.env`:

```bash
# Clawti PostgreSQL connection (points to clawti's database)
CLAWTI_PG_URL=postgresql://user:password@localhost:5432/clawtipg

# Service authentication key (shared secret between clawti and alan-bot-service)
CLAWTI_SERVICE_KEY=<generate-secure-random-key>
```

Generate a secure key:
```bash
openssl rand -base64 32
```

### 3. Start Alan Bot Service

```bash
cd alan-bot-service
pnpm install
pnpm build
pnpm start
```

The service will log: `[alan] clawti PG mode enabled`

## API Endpoints

### POST /clawti/chat

Non-streaming chat endpoint.

**Request:**
```json
{
  "workspace_key": "userId_characterId",
  "message": "Hello!",
  "timestamp": "2026-03-05T10:00:00Z" // optional
}
```

**Response:**
```json
{
  "reply": "Hi there!",
  "decision": "reply",
  "emotion": { "joy": 0.7, "trust": 0.6, ... },
  "impulse": "..."
}
```

### POST /clawti/chat/stream

SSE streaming chat endpoint (same request format).

**Response:** Server-Sent Events stream
```
data: {"type":"token","content":"Hi there!"}

data: {"type":"done","decision":"reply"}
```

### GET /clawti/health

Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "mode": "clawti-pg"
}
```

## Authentication

All endpoints require `x-service-key` header matching `CLAWTI_SERVICE_KEY`.

Example:
```bash
curl -X POST http://localhost:3000/clawti/chat \
  -H "Content-Type: application/json" \
  -H "x-service-key: your-secret-key" \
  -d '{"workspace_key":"user123_char456","message":"Hello"}'
```

## Implementation Files

### Route Handler
- `src/server/routes/clawti.ts` - HTTP endpoints

### Engine
- `src/storage/pg/clawti-engine.ts` - Main pipeline orchestration

### Storage Adapters
- `src/storage/pg/clawti-card-data-pg.ts` - Character data from clawti DB
- `src/storage/pg/clawti-chat-history-pg.ts` - Chat history from clawti DB
- `src/storage/pg/clawti-emotion-state-pg.ts` - Emotion state in alan-bot-service DB
- `src/storage/pg/clawti-memory-pg.ts` - Structured memory in alan-bot-service DB
- `src/storage/pg/clawti-wi-store-pg.ts` - World Info in alan-bot-service DB

### Registration
- `src/server/index.ts` - Routes registered conditionally based on `CLAWTI_PG_URL`

## Testing

```bash
# Health check
curl http://localhost:3000/clawti/health \
  -H "x-service-key: your-key"

# Chat test
curl -X POST http://localhost:3000/clawti/chat \
  -H "Content-Type: application/json" \
  -H "x-service-key: your-key" \
  -d '{
    "workspace_key": "test-user_test-char",
    "message": "Hello, how are you?"
  }'
```

## Notes

- Follows the same pattern as soulvai integration
- Multi-tenant with workspace key isolation
- Emotion, memory, and WI state persisted across requests
- Character data and chat history read from clawti's database
- Pipeline state stored in alan-bot-service's database

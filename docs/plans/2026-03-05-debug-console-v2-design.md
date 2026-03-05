# Alan Debug Console v2 Design

> Date: 2026-03-05
> Status: Approved
> Replaces: docs/debug-console-api-first-prd-v1.md
> Parameter Reference: docs/alan-engine-parameter-spec-v1.md

---

## 1. Problem Statement

The v1 debug console has three critical issues:

1. **Fragile** — 4 separate processes (mock-llm, social, alan, dashboard); any crash breaks the entire experience.
2. **Config lost on refresh** — Settings scattered between env vars, localStorage, and server state; changes don't persist reliably.
3. **Incomplete coverage** — Only ~60% of Alan engine capabilities are exposed; impulse params, proactive policy, WI weights, memory, delivery modes, and many behavioral controls are black-boxed.

## 2. Goals

1. Single-process production deployment — one URL serves everything.
2. All engine parameters adjustable from the UI, persisted per user.
3. 100% engine capability coverage — no black boxes during testing.
4. Schema-driven parameter UI — engine evolution requires zero frontend changes for new parameters.
5. Multi-user isolation on LAN via nickname-based tenants.

## 3. Architecture

### 3.1 Production (single process)

```
Alan Hono Server (:7089)
  /api/v1/*     -> Engine API (tenant-isolated)
  /v1/messages  -> Anthropic-compatible endpoint
  /*            -> Static SPA (Vite build output)
```

### 3.2 Development (two processes)

```
Vite Dev Server (:5173) -> proxy /api/v1/* -> Alan (:7089)
Alan Hono Server (:7089)
```

### 3.3 Tech Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Frontend framework | React + Vite | Fast HMR, builds to static, no runtime server |
| UI components | shadcn/ui + Tailwind CSS | High quality, zero runtime dependency |
| State management | zustand + persist middleware | Lightweight, localStorage persistence |
| Streaming | Native fetch + ReadableStream | No extra dependencies for SSE |
| Backend | Hono (existing) | Already powers Alan, serves static files natively |
| Data viz | Recharts (lightweight) | Radar chart, bar chart for emotions/impulse |

### 3.4 Authentication

- First visit: enter nickname (e.g., "jehuty")
- Nickname = tenant ID, sent as `x-alan-tenant-id` header
- Backend creates isolated workspace at `{workspace}/tenants/{nickname}/`
- Any device, same nickname = same state restored
- No password (LAN-only use case)

### 3.5 Forward Compatibility: Schema-Driven UI

The `/setup > Behavior Params` tab uses a generic form renderer driven by `GET /api/v1/schema`.

```
Engine adds parameter -> schema endpoint includes it -> UI renders it automatically
```

Rendering rules:
- `number` with min/max -> slider + input box
- `enum` with options -> dropdown select
- `boolean` -> toggle switch
- `string` -> text input

Each parameter shows: current value, default value, description, subsystem group.

Only features requiring **special interaction** (new visualizations, new page types) need manual frontend work.

---

## 4. Pages

### 4.1 Login

- Single input: nickname
- Enter to proceed
- Stored in zustand persist (auto-login on return)

### 4.2 `/` Dashboard

| Section | Content | Data Source |
|---------|---------|-------------|
| Engine Status | Uptime, agent_id, active character, S1/S2 model & connectivity | `GET /api/v1/health`, `GET /api/v1/state` |
| Emotion Radar | 6-dimension current values vs baseline, auto-refresh 3s | `GET /api/v1/state` |
| Impulse Gauge | Current value, fire_threshold line, 7-component bar chart | `GET /api/v1/state` |
| Memory Overview | Recent commitments list, fact count | `GET /api/v1/memory/commitments` |
| Recent Activity | Last 5 traces: time, trigger, decision, duration | `GET /api/v1/debug/traces?last=5` |

### 4.3 `/setup` Configuration Center

4 tabs:

#### Tab 1: Models

- S1 config: base_url, api_key (masked), model, api_format, timeout_ms
- S2 config: same + max_tokens, degrade_style
- Probe button (connectivity test)
- Quick paste parser (auto-detect from pasted text)
- All changes save to tenant storage immediately
- API: `GET/POST /api/v1/models`, `POST /api/v1/models/parse`, `POST /api/v1/models/probe`, `PUT /api/v1/models/active`

#### Tab 2: Assets

**Character Cards:**
- Upload: ST Card (PNG with tEXt / JSON) or zip (full workspace bundle)
- Zip validation: check for required files (IDENTITY.md, SOUL.md, emotion_state.md, IMPULSE.md, internal/card-data.json); warn on missing files with specific remediation
- List with activate button
- Click to view card details (all parsed fields)
- API: `GET/POST /api/v1/cards`, `POST /api/v1/cards/:id/activate`

**Worldbooks:**
- Upload, list, activate/enable/disable toggles
- API: `GET/POST /api/v1/worldbooks`, enable/disable endpoints

**Presets:**
- Upload, list, activate/enable/disable toggles
- API: `GET/POST /api/v1/presets`, enable/disable endpoints

#### Tab 3: Behavior Params (schema-driven)

- Fetches `GET /api/v1/schema`
- Renders parameter groups: Impulse, Emotion, WI, Proactive, Output
- Each param: slider/dropdown/toggle with label, current value, default, description
- Changes apply immediately via `POST /api/v1/config` (new endpoint)
- Persisted to tenant workspace

#### Tab 4: Advanced

| Control | Description | API |
|---------|-------------|-----|
| Goals | Form view + raw JSON toggle; set primary/secondary mission | `/api/v1/goals/*` |
| Force Reply Mode | off / force-reply / force-hesitate / force-suppress | `POST /api/v1/testing/reply-mode` |
| Impulse Bypass | Toggle: ON = skip impulse calc, always reply | `POST /api/v1/testing/reply-mode` with `mode: force-reply` |
| Proactive Toggle | Enable/disable autonomous outreach | Proactive policy API |
| Companion Mode | Toggle | Config update |
| Fault Injection | S1 timeout, S2 degrade presets | `/api/v1/debug/faults/*` |
| Debug Mode | Toggle verbose logging | Config update |
| Custom Emotions | View/edit custom emotion dimensions | `/api/v1/custom-emotions` |

### 4.4 `/chat` Conversation

**Layout: dual-pane**

| Left Pane | Right Pane |
|-----------|------------|
| Fragmented delivery preview (simulates real user experience with natural delays) | Full reply (complete text + status summary shown immediately) |

**Toolbar:**
- Single-turn / Multi-turn toggle (single = clear context each message)
- Session management: new session, switch, delete
- Event simulate dropdown: trigger heartbeat / cron / social_notification / system_event
- API: `POST /api/v1/chat/messages/stream`, `POST /api/v1/debug/simulate`

**Per-message info (right pane):**
- Decision badge (reply/hesitate/suppress)
- Impulse value
- Emotion delta summary
- WI hits count
- Trace link -> `/traces/:id`

**Proactive messages:**
- Display inline with different styling (e.g., subtle background)
- Show trigger reason (emotion/idle/commitment/night_checkin)
- API: `GET /api/v1/proactive/messages`

### 4.5 `/traces/:id` Trace Detail

Dedicated page per trace, linked from chat messages.

| Section | Content |
|---------|---------|
| Overview | Trigger type, timestamp, decision, total duration |
| S1 Block | Full input prompt, full output (classification, emotion interpretation, WI suggestions, social actions) |
| S2 Block | Full input prompt, full output (character reply raw text) |
| Decision Chain | Visual pipeline: trigger -> S1 -> emotion update -> impulse calc -> decision -> S2 -> actions |
| WI Explain | Each considered WI entry with 4-channel scores, activated/rejected, reason |
| Social Actions | post_moment, like, comment produced this turn |
| Metrics | S1/S2 latency, token usage (in/out), degraded flag, quality layer info |

**`/traces` list page:**
- Table sorted by time
- Filter by: trigger type, decision type, date range
- API: `GET /api/v1/debug/traces`

### 4.6 `/logs` Logs & Export

- Recent coordinator metrics table (time, trigger, decision, duration, tokens, degraded)
- Filter by: time range, trigger type, decision
- One-click export: `POST /api/v1/debug/export` -> downloads zip containing:
  - All traces
  - Emotion history
  - Config snapshot
  - Memory dump
  - Recent chat history

---

## 5. New Backend Endpoints Required

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/schema` | Parameter schema for UI rendering |
| POST | `/api/v1/config` | Update runtime config (per-tenant, persisted) |
| GET | `/api/v1/config` | Read current runtime config |

All other endpoints already exist per the parameter spec document.

---

## 6. Data Flow

### 6.1 Config Persistence

```
User changes param in UI
  -> zustand updates local state (instant feedback)
  -> POST /api/v1/config { key: value }
  -> Backend updates tenant config file
  -> Engine hot-reloads affected subsystem
  -> Next request uses new config
```

On login:
```
User enters nickname
  -> GET /api/v1/config (tenant's persisted config)
  -> zustand hydrates from server response
  -> UI reflects saved state
```

### 6.2 Chat Message Flow

```
User types message
  -> POST /api/v1/chat/messages/stream
  -> SSE stream begins
  -> event: start  { trace_id, decision }
  -> event: delta  { text } (repeats)
  -> event: done   { trace_id, decision, reply, metrics, impulse, emotion }

Left pane: renders deltas with fragmented timing
Right pane: waits for done event, shows complete reply + status
```

### 6.3 Schema-Driven Rendering

```
Page load: GET /api/v1/schema
  -> Returns grouped parameters with types, defaults, ranges, current values
  -> React renders form controls per type
  -> On change: POST /api/v1/config
```

---

## 7. Zip Upload Validation

Required files for a valid Alan workspace zip:

| File | Required | Description |
|------|----------|-------------|
| `IDENTITY.md` | Yes | Character identity |
| `SOUL.md` | Yes | Character soul/personality |
| `emotion_state.md` | Yes | Initial emotion state |
| `IMPULSE.md` | Yes | Impulse configuration |
| `internal/card-data.json` | Yes | Parsed card data |
| `internal/greetings.json` | No | Greeting messages |
| `internal/extensions.json` | No | Extension config |

On missing required files: show warning dialog listing missing files with descriptions of what each file contains, allowing user to cancel or proceed with defaults.

---

## 8. Navigation

```
Sidebar (always visible):
  [Avatar + Nickname]
  [Active Character Name]
  ----
  Dashboard        /
  Configuration    /setup
  Chat             /chat
  Traces           /traces
  Logs             /logs
```

---

## 9. Non-Goals (explicitly excluded)

1. Mobile-optimized layout (functional on mobile, not optimized)
2. Multi-tenant admin panel (each user manages only their own tenant)
3. Real-time collaboration (single user per tenant session)
4. Custom theme/styling (functional default theme only)
5. Internationalization (Chinese UI with English parameter names)

---

## 10. Success Criteria

1. Single `npm run build && npm start` serves both API and frontend on one port.
2. Any LAN user can open the URL, enter nickname, and start testing within 30 seconds.
3. All parameters from `alan-engine-parameter-spec-v1.md` are adjustable from the UI.
4. Config changes persist across browser close/reopen and device switch (same nickname).
5. Chat shows both fragmented preview and complete reply with trace links.
6. Trace page displays full S1/S2 prompts and complete decision pipeline.
7. Adding a new engine parameter requires only updating the schema endpoint, not the frontend.

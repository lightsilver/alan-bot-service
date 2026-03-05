# Alan Engine Parameter & API Specification v1

> Date: 2026-03-05
> Status: Living document (updates with engine iterations)
> Scope: All runtime-configurable parameters and API endpoints

This document is the single source of truth for the Alan engine's configurable surface. The debug console's schema-driven UI reads from this specification via `GET /api/v1/schema`.

---

## 1. Parameter Groups

### 1.1 System 1 (Fast Classification)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `system1_base_url` | string | `http://127.0.0.1:8080` | valid URL | LLM gateway URL for S1 |
| `system1_model` | string | `gemini-2.5-flash` | model ID | S1 model name |
| `system1_api_key` | string | - | - | API key (optional if proxy handles auth) |
| `system1_api_format` | enum | `anthropic` | `anthropic`, `openai` | API wire format |
| `s1_timeout_ms` | number | `20000` | [1000, 120000] | Timeout before degrade fallback |

### 1.2 System 2 (Reply Generation)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `system2_base_url` | string | `http://127.0.0.1:8080` | valid URL | LLM gateway URL for S2 |
| `system2_model` | string | `claude-opus-4-6` | model ID | S2 model name |
| `system2_api_key` | string | - | - | API key (optional if proxy handles auth) |
| `system2_api_format` | enum | `anthropic` | `anthropic`, `openai` | API wire format |
| `s2_timeout_ms` | number | `20000` | [1000, 120000] | Timeout per attempt before retry/degrade |
| `s2_max_tokens` | number | `4000` | [100, 16000] | Max tokens for S2 response |
| `s2_degrade_style` | enum | `legacy` | `legacy`, `kaomoji` | Degrade fallback style ("..." vs emoticon) |

### 1.3 Impulse (Motivation Calculator)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `fire_threshold` | number | `0.15` | [0.0, 1.0] | Impulse score above which agent decides to reply |
| `base_impulse` | number | `0.3` | [0.0, 1.0] | Base impulse level before component additions |
| `urgency_weight` | number | `1.0` | [0.0, 5.0] | Weight for emotion urgency component |
| `user_message_increment` | number | `0.1` | [0.0, 0.5] | Impulse increment per unreplied user message |
| `time_threshold` | number | `2.0` | [0.0, 24.0] | Hours threshold for time pressure sigmoid |
| `steepness` | number | `1.0` | [0.1, 10.0] | Sigmoid steepness for time pressure |
| `memory_pressure_weight` | number | `0.2` | [0.0, 1.0] | Weight for memory pressure contribution |

7 additive components: `impulse = clamp(0,1, base + emotion_urgency + suppression_pressure + memory_pressure + time_pressure + event_importance + user_msg_increment)`

### 1.4 Emotion (6-Dimension Decay Model)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `half_life` | number | `2.0` | [0.5, 24.0] | Hours for exponential decay toward baseline |
| `max_delta` | number | `0.3` | [0.0, 1.0] | Max absolute delta from S1 per update |

6 core dimensions: `joy`, `sadness`, `anger`, `anxiety`, `longing`, `trust` (all [0, 1]).

**Custom emotions** can extend with arbitrary dimensions:

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `custom_emotion.type` | enum | - | `affect`, `preference`, `motif` | Category (affects decay rate) |
| `custom_emotion.baseline` | number | `0.5` | [0.0, 1.0] | Baseline value |
| `custom_emotion.range` | [number, number] | `[0.0, 1.0]` | - | Valid range |

Half-life by type: affect=4h, preference=8h, motif=16h.

### 1.5 World Info (4-Signal Activation)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `wi_weights.text_scanner` | number | `0.4` | [0.0, 1.0] | Weight for keyword matching signal |
| `wi_weights.semantic_scorer` | number | `0.3` | [0.0, 1.0] | Weight for embedding similarity signal |
| `wi_weights.state_evaluator` | number | `0.2` | [0.0, 1.0] | Weight for emotion state conditions |
| `wi_weights.temporal_evaluator` | number | `0.1` | [0.0, 1.0] | Weight for time-based conditions |
| `wi_activation_threshold` | number | `0.5` | [0.0, 1.0] | Score threshold for activation |

Combined score: `text*0.4 + semantic*0.3 + state*0.2 + temporal*0.1 >= threshold`

### 1.6 Proactive (Autonomous Outreach)

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `proactive_base_minutes` | number | `5` | [1, 1440] | Base scheduler interval |
| `proactive_min_minutes` | number | `1` | [0.1, 60] | Hard floor for interval |
| `proactive_max_minutes` | number | `480` | [60, 1440] | Hard ceiling for interval |
| `proactive_timezone_offset_hours` | number | auto | [-12.0, 14.0] | User timezone offset from UTC |
| `proactive_cooldown_emotion_hours` | number | `4` | [0.5, 24.0] | Emotion trigger cooldown |
| `proactive_cooldown_idle_hours` | number | `8` | [1.0, 24.0] | Idle trigger cooldown |
| `proactive_cooldown_night_checkin_hours` | number | `12` | [1.0, 24.0] | Night check-in cooldown |
| `proactive_cooldown_commitment_due_hours` | number | `2` | [0.5, 24.0] | Commitment-due cooldown |
| `proactive_quiet_hours_start` | number | `23` | [0, 23] | Quiet hours begin (24h format) |
| `proactive_quiet_hours_end` | number | `7` | [0, 23] | Quiet hours end (24h format) |
| `proactive_quiet_hours_urgent_confidence` | number | `0.92` | [0.5, 1.0] | Threshold to override quiet hours |

### 1.7 Output & Quality

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `output_style` | enum | - | `default`, `casual` | Writing quality rules |
| `sampling_preset` | enum | - | `balanced`, `creative`, `controlled` | S2 sampling strategy |
| `companion_mode` | boolean | `false` | - | Relaxes non-safety writing guards |
| `disabled_guards` | string[] | `[]` | guard IDs | Specific guards to disable |
| `character_language` | enum | `zh` | `zh`, `en`, `ja` | Narrative generation language |

### 1.8 Delivery Mode

Automatic selection based on emotion state:

| Mode | Trigger Condition | Behavior |
|------|-------------------|----------|
| `burst` | joy > 0.7 | Multiple quick segments |
| `fragmented` | default | Natural paragraph breaks with delays |
| `minimal` | anxiety > 0.6 OR trust < 0.3 | Sparse, cautious segments |
| `single` | sadness > 0.6 OR anger > 0.6 | One unified message block |

### 1.9 General

| Parameter | Type | Default | Range | Description |
|-----------|------|---------|-------|-------------|
| `port` | number | `7088` | [1, 65535] | API server port |
| `agent_id` | string | `alan-default` | - | Agent identifier |
| `session_timeout_hours` | number | `4` | [1, 720] | Session timeout |
| `merge_window_ms` | number | `2000` | [0, 10000] | Message merge window for batching |
| `debug_mode` | boolean | `false` | - | Enable debug-only endpoints |

### 1.10 Infrastructure (not user-facing)

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `embedding_url` | string | `http://127.0.0.1:8098` | Embedding proxy URL |
| `embedding_api_key` | string | - | Embedding API key |
| `embedding_model` | string | - | Embedding model name |
| `event_bus_url` | string | `` | Event bus URL (empty = disabled) |
| `event_bus_key` | string | `` | Event bus API key |
| `import_llm_base_url` | string | S1 fallback | Card import LLM URL |
| `import_llm_model` | string | S1 fallback | Card import LLM model |
| `parse_llm_base_url` | string | `https://api.siliconflow.cn` | Config parse LLM URL |
| `parse_llm_model` | string | `Pro/moonshotai/Kimi-K2.5` | Config parse LLM model |

---

## 2. API Endpoints

### 2.1 Health & State

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/health` | Agent health check with uptime |
| GET | `/api/v1/state` | Aggregated state snapshot |
| GET | `/api/v1/metrics` | Recent coordinator metrics |
| GET | `/api/v1/schema` | **NEW** — Engine parameter schema for UI rendering |

### 2.2 Chat

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/chat/sessions` | List sessions |
| GET | `/api/v1/chat/history` | Message history |
| POST | `/api/v1/chat/messages` | Synchronous chat |
| POST | `/api/v1/chat/messages/stream` | SSE streaming chat |

### 2.3 Cards

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/cards` | List cards |
| POST | `/api/v1/cards/upload` | Upload card (PNG/JSON/zip) |
| GET | `/api/v1/cards/:id` | Card detail |
| POST | `/api/v1/cards/:id/activate` | Activate card |

### 2.4 Presets

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/presets` | List presets |
| POST | `/api/v1/presets/upload` | Upload preset |
| GET | `/api/v1/presets/:id` | Preset detail |
| POST | `/api/v1/presets/:id/activate` | Activate |
| POST | `/api/v1/presets/:id/enable` | Enable |
| POST | `/api/v1/presets/:id/disable` | Disable |

### 2.5 Worldbooks

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/worldbooks` | List worldbooks |
| POST | `/api/v1/worldbooks/upload` | Upload worldbook |
| GET | `/api/v1/worldbooks/:id` | Worldbook detail |
| POST | `/api/v1/worldbooks/:id/activate` | Activate |
| POST | `/api/v1/worldbooks/:id/enable` | Enable |
| POST | `/api/v1/worldbooks/:id/disable` | Disable |

### 2.6 Models

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/models` | List registered models |
| POST | `/api/v1/models` | Register new model |
| POST | `/api/v1/models/parse` | Parse config from text |
| POST | `/api/v1/models/probe` | Test connectivity |
| PUT | `/api/v1/models/active` | Set active S1/S2 |
| DELETE | `/api/v1/models/:id` | Remove model |

### 2.7 Goals

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/goals/state` | Current goal state |
| GET | `/api/v1/goals/audit` | Goal change history |
| POST | `/api/v1/goals/mission` | Set primary/secondary |
| POST | `/api/v1/goals/mission/clear` | Clear goals |
| POST | `/api/v1/goals/mission/swap` | Swap primary/secondary |
| GET | `/api/v1/goals/config` | Goal definitions |
| POST | `/api/v1/goals/config` | Update definitions |
| POST | `/api/v1/goals/config/validate` | Validate syntax |

### 2.8 Memory

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/memory/commitments` | List commitments |
| POST | `/api/v1/memory/commitments/:id/status` | Update commitment status |
| GET | `/api/v1/admin/memory-extraction` | Extraction profile info |
| POST | `/api/v1/admin/memory-extraction/reload` | Reload profile |

### 2.9 Proactive

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/proactive/status` | Typing state + unread count |
| GET | `/api/v1/proactive/messages` | List proactive messages |
| POST | `/api/v1/proactive/messages/:id/read` | Mark read |
| POST | `/api/v1/proactive/messages/:id/mute` | Dismiss |
| GET | `/api/v1/proactive/policy` | Current policy |
| POST | `/api/v1/proactive/policy` | Update policy |
| POST | `/api/v1/proactive/policy/reset` | Reset to defaults |
| GET | `/api/v1/proactive/policy/templates` | List templates |
| POST | `/api/v1/proactive/policy/templates/:id/apply` | Apply template |
| GET | `/api/v1/proactive/policy/audit` | Policy change history |

### 2.10 Debug & Testing

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/debug/simulate` | Simulate pipeline run |
| GET | `/api/v1/debug/traces` | Recent traces |
| GET | `/api/v1/debug/traces/:id` | Trace detail |
| POST | `/api/v1/debug/wi/explain` | WI activation explanation |
| GET | `/api/v1/debug/faults` | Fault injection state |
| POST | `/api/v1/debug/faults` | Set fault injection |
| GET | `/api/v1/debug/faults/presets` | Fault presets |
| POST | `/api/v1/debug/faults/presets/:id` | Apply fault preset |
| GET | `/api/v1/debug/export` | Export debug bundle |
| GET | `/api/v1/testing/reply-mode` | Get force reply mode |
| POST | `/api/v1/testing/reply-mode` | Set force reply mode |

### 2.11 Custom Emotions

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/custom-emotions` | List custom dimensions |
| POST | `/api/v1/custom-emotions` | Update profile + gains |

### 2.12 Admin

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/admin/reimport` | Re-import active card |
| POST | `/api/v1/admin/archive` | Archive old messages |

---

## 3. Schema Endpoint (NEW)

`GET /api/v1/schema` returns the parameter definition for schema-driven UI rendering.

Response shape:

```json
{
  "ok": true,
  "data": {
    "groups": [
      {
        "id": "impulse",
        "label": "Impulse (Motivation)",
        "params": [
          {
            "key": "fire_threshold",
            "type": "number",
            "default": 0.15,
            "min": 0,
            "max": 1,
            "step": 0.05,
            "description": "Impulse score above which agent decides to reply",
            "current": 0.15
          }
        ]
      }
    ]
  }
}
```

Frontend renders each group as a section, each param by its `type`:
- `number` with min/max -> slider + input
- `enum` with options -> select dropdown
- `boolean` -> toggle switch
- `string` -> text input

When engine adds new parameters, they appear in schema automatically. Zero frontend changes needed.

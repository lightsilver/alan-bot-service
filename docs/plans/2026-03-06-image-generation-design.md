# Alan Image Generation PRD

> Version: 1.0
> Date: 2026-03-06
> Status: Draft

## 1. Overview

为 Alan 引擎增加角色图片生成能力。v1 提供 HTTP API，由前端/管理端按需调用，不与角色对话行为耦合。

核心流程：从数据库取参考图 -> LLM 改写自然语言为结构化提示词 -> 调用火山引擎 Seedream 5.0 API -> 返回图片 URL。

## 2. Goals & Non-Goals

### Goals (v1)

- 提供 REST API 供前端/管理端调用图片生成
- 支持参考图 + 提示词的生图模式（Seedream 5.0）
- 自然语言提示词自动改写为结构化提示词（独立 LLM 配置）
- 参考图数据库管理（CRUD + 随机抽取）
- 透传 Seedream 参数，零改动兼容未来新模式
- 预留内部接口供 Alan 对话模块调用

### Non-Goals (v1)

- 角色行为驱动的自动生图（v2）
- 定时/批量生图策略（v2）
- 生成结果持久化存储（v1 仅返回 URL）
- 生成结果推送到聊天（v1 不涉及）
- 文生图、多参考图等其他 Seedream 模式的专门适配（通过透传参数天然支持，但不专门设计 UI/逻辑）

## 3. Architecture

```
Frontend / Admin
  |
  v  POST /api/v1/image/generate
+------------------------------------------+
| Alan Image Module                        |
|                                          |
|  ImageService (orchestrator)             |
|    |                                     |
|    +-- ReferenceImageStore (DB)          |
|    |     query by character_id           |
|    |     random pick one                 |
|    |                                     |
|    +-- PromptRewriter (LLM)             |
|    |     independent LLM config          |
|    |     natural language -> structured   |
|    |     optional: conversation context   |
|    |                                     |
|    +-- SeedreamClient (HTTP)             |
|          Volcengine Seedream 5.0 API     |
|          model: doubao-seedream-5-0-260128|
+------------------------------------------+
  |
  v  { image_url, prompt_used }
Frontend / Admin
```

### Module Breakdown

| Module | File | Responsibility |
|--------|------|----------------|
| **ImageService** | `src/image/index.ts` | Orchestration: fetch ref image -> rewrite prompt -> call Seedream -> return result |
| **PromptRewriter** | `src/image/prompt-rewriter.ts` | Call LLM to convert natural language to Seedream-optimized structured prompt |
| **SeedreamClient** | `src/image/seedream-client.ts` | Wrap Volcengine Seedream 5.0 API, handle auth, request/response |
| **ReferenceImageStore** | `src/image/reference-store.ts` | DB operations for reference images: CRUD + random pick |
| **API Routes** | `src/server/routes/image.ts` | HTTP endpoints for image generation and reference image management |
| **Types** | `src/image/types.ts` | Type definitions for the image module |

## 4. API Design

### 4.1 Generate Image

```
POST /api/v1/image/generate
```

**Request:**

```typescript
{
  // Required
  character_id: string;

  // Prompt (at least one required)
  prompt?: string;                         // Natural language, will be rewritten by LLM
  structured_prompt?: string;              // Direct structured prompt, skips LLM rewrite

  // Reference image (optional)
  reference_image_id?: string;             // Specific ref image; if omitted, random pick

  // Conversation context (optional, for Alan dialogue module integration)
  conversation_context?: string;           // Passed to LLM rewriter for context-aware prompts

  // Seedream params (optional, overrides defaults)
  seedream_params?: Record<string, unknown>;
}
```

**Default Seedream params (when not overridden):**

```json
{
  "model": "doubao-seedream-5-0-260128",
  "resolution": "2K",
  "aspect_ratio": "9:16"
}
```

**Response (success):**

```typescript
{
  success: true;
  image_url: string;           // Generated image URL from Seedream
  prompt_used: string;         // The structured prompt actually sent to Seedream
  reference_image_url: string; // Which reference image was used
}
```

**Response (error):**

```typescript
{
  success: false;
  error: string;               // Error description
  code: string;                // Error code (e.g., "NO_REFERENCE_IMAGES", "SEEDREAM_ERROR", "LLM_REWRITE_FAILED")
}
```

### 4.2 Reference Image Management

```
GET    /api/v1/image/references?character_id=alin
POST   /api/v1/image/references
DELETE /api/v1/image/references/:id
```

**POST body:**

```typescript
{
  character_id: string;
  url: string;            // Image URL or local file path
  description?: string;   // Optional description for context
}
```

**GET response:**

```typescript
{
  references: Array<{
    id: string;
    character_id: string;
    url: string;
    description: string | null;
    created_at: string;
  }>;
}
```

## 5. Internal Interface (Conversation Module Hook)

Alan 对话模块（Pipeline/System 2）可通过内部函数调用图片生成，不经过 HTTP：

```typescript
interface ImageService {
  generate(request: {
    characterId: string;
    prompt: string;
    conversationContext?: string;   // Dialogue history or summary
    referenceImageId?: string;
    seedreamParams?: Record<string, unknown>;
  }): Promise<{
    imageUrl: string;
    promptUsed: string;
  }>;
}
```

v1 不在 Pipeline 中主动调用此接口，仅暴露。v2 可由 System 1 输出 `generate_image` action 来触发。

## 6. Data Model

```sql
CREATE TABLE IF NOT EXISTS reference_images (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_reference_images_character ON reference_images(character_id);
```

## 7. Configuration

在 Alan 的 config 中新增 `image` 段：

```json
{
  "image": {
    "enabled": true,
    "llm": {
      "base_url": "https://...",
      "api_key": "sk-...",
      "model": "...",
      "system_prompt": "You are an image prompt engineer..."
    },
    "seedream": {
      "api_key": "...",
      "endpoint": "https://...",
      "model": "doubao-seedream-5-0-260128",
      "defaults": {
        "resolution": "2K",
        "aspect_ratio": "9:16"
      }
    }
  }
}
```

- `image.llm`: Prompt rewriter 的独立 LLM 配置，与 Alan 主对话 LLM 解耦
- `image.seedream`: 火山引擎 Seedream API 配置
- `image.seedream.defaults`: 默认生图参数，被请求中的 `seedream_params` 覆盖

## 8. Prompt Rewriting

PromptRewriter 的职责：

1. 接收自然语言描述（如"穿红裙子在海边看日落"）
2. 可选接收对话上下文
3. 调用配置的 LLM，使用专用 system prompt
4. 输出 Seedream 优化的结构化提示词

**LLM System Prompt 要点：**

- 角色：Seedream 5.0 prompt engineer
- 输入：用户的自然语言描述 + 可选的角色描述/对话上下文
- 输出：适合 Seedream 5.0 的英文结构化 prompt
- 规则：保持角色一致性、描述具体视觉元素（构图、光影、色调、服装细节等）

如果请求中提供了 `structured_prompt`，则跳过此步骤直接使用。

## 9. Error Handling

| Scenario | Behavior |
|----------|----------|
| character_id 无参考图 | 返回 `NO_REFERENCE_IMAGES` 错误 |
| LLM 改写失败 | 返回 `LLM_REWRITE_FAILED` 错误 |
| Seedream API 失败 | 返回 `SEEDREAM_ERROR` + 原始错误信息 |
| 未提供 prompt 也未提供 structured_prompt | 返回 `NO_PROMPT` 错误 |
| image module 未启用 | 返回 `IMAGE_DISABLED` 错误 |

## 10. Future Considerations (v2+)

以下功能 v1 不实现，但架构设计已预留扩展点：

- **角色行为驱动**：System 1 新增 `generate_image` action type，Pipeline 中调用 ImageService
- **定时/批量策略**：管理端配置规则，后台 cron 调用 ImageService
- **生成结果持久化**：新增 generated_images 表，记录历史
- **推送到聊天**：通过 DeliveryAdapter 将图片作为角色消息发送
- **多模式适配**：文生图（无参考图）、多参考图合成等，通过 seedream_params 透传已天然支持
- **图片风格预设**：预定义风格模板（anime, realistic, watercolor...），映射为 seedream_params 组合

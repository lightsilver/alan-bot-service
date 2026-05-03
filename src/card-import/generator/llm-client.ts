/**
 * Shared LLM client for card generators.
 * Supports both Anthropic (/v1/messages) and OpenAI (/chat/completions) API formats.
 *
 * OpenAI branch strategy:
 *   1. Inject JSON schema into system prompt (fallback for models without tool_choice support)
 *   2. Send tools + tool_choice for models that support forced function calling
 *   3. Parse response: tool_calls first, then extract JSON from content
 *   This makes the client work with SiliconFlow, evolink (Gemini), and any OpenAI-compatible API.
 */

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    required?: string[];
    properties: Record<string, unknown>;
  };
}

/**
 * Resolve the import-LLM endpoint + optional fallback from AlanConfig.
 * Returns fields ready to spread into callGeneratorLLM options.
 */
export function resolveImportLLMConfig(config: {
  import_llm_base_url?: string;
  import_llm_model?: string;
  import_llm_api_key?: string;
  import_llm_api_format?: 'anthropic' | 'openai';
  import_llm_timeout_ms?: number;
  import_llm_fallback_base_url?: string;
  import_llm_fallback_model?: string;
  import_llm_fallback_api_key?: string;
  import_llm_fallback_api_format?: 'anthropic' | 'openai';
  import_llm_fallback_delay_ms?: number;
  system1_base_url?: string;
  system1_model?: string;
  s1_api_key?: string;
  system1_api_format?: 'anthropic' | 'openai';
}): {
  baseUrl: string;
  model: string;
  apiKey: string | undefined;
  format: 'anthropic' | 'openai';
  timeoutMs?: number;
  fallback?: {
    baseUrl: string;
    model: string;
    apiKey: string | undefined;
    format: 'anthropic' | 'openai';
  };
  fallbackDelayMs?: number;
} {
  const baseUrl = config.import_llm_base_url ?? config.system1_base_url ?? '';
  const model = config.import_llm_model ?? config.system1_model ?? '';
  const apiKey = config.import_llm_api_key ?? config.s1_api_key;
  const format = config.import_llm_api_format ?? config.system1_api_format ?? 'openai';

  const fallback = config.import_llm_fallback_base_url && config.import_llm_fallback_model
    ? {
        baseUrl: config.import_llm_fallback_base_url,
        model: config.import_llm_fallback_model,
        apiKey: config.import_llm_fallback_api_key ?? apiKey,
        format: config.import_llm_fallback_api_format ?? 'openai' as const,
      }
    : undefined;

  return {
    baseUrl,
    model,
    apiKey,
    format,
    timeoutMs: config.import_llm_timeout_ms,
    fallback,
    fallbackDelayMs: config.import_llm_fallback_delay_ms,
  };
}

export interface GeneratorCallOptions {
  baseUrl: string;
  model: string;
  apiKey: string | undefined;
  format: 'anthropic' | 'openai';
  systemPrompt: string;
  userMessage: string;
  toolName: string;
  toolDef: ToolDefinition;
  maxTokens?: number;
  logPrefix: string;
  /** Per-request timeout. Default 180s. Shorter values fail fast. */
  timeoutMs?: number;
  /** Optional fallback — tried once if primary returns null. */
  fallback?: {
    baseUrl: string;
    model: string;
    apiKey: string | undefined;
    format: 'anthropic' | 'openai';
  };
  /** Delay before racing the fallback attempt. Default 10s. */
  fallbackDelayMs?: number;
}

export interface GeneratorCallResult {
  input: Record<string, unknown>;
  usage: { input_tokens: number; output_tokens: number };
}

/**
 * Call the generator LLM with tool use, abstracting Anthropic vs OpenAI wire format.
 * Returns null on any failure (non-throwing).
 */
export async function callGeneratorLLM(
  options: GeneratorCallOptions,
): Promise<GeneratorCallResult | null> {
  const {
    systemPrompt,
    userMessage,
    toolName,
    toolDef,
    maxTokens = 4096,
    logPrefix,
    timeoutMs,
    fallback,
    fallbackDelayMs = 10_000,
  } = options;

  const tryOnce = async (
    baseUrl: string,
    model: string,
    apiKey: string | undefined,
    format: 'anthropic' | 'openai',
    prefix: string,
  ): Promise<GeneratorCallResult | null> => {
    const base = baseUrl.replace(/\/$/, '');
    try {
      if (format === 'openai') {
        return await callOpenAI({ base, model, apiKey, systemPrompt, userMessage, toolName, toolDef, maxTokens, logPrefix: prefix, timeoutMs });
      } else {
        return await callAnthropic({ base, model, apiKey, systemPrompt, userMessage, toolName, toolDef, maxTokens, logPrefix: prefix, timeoutMs });
      }
    } catch (err) {
      console.error(`${prefix} LLM call failed:`, err);
      return null;
    }
  };

  if (!fallback) {
    return tryOnce(
      options.baseUrl,
      options.model,
      options.apiKey,
      options.format,
      logPrefix,
    );
  }

  const primaryPromise = tryOnce(
    options.baseUrl,
    options.model,
    options.apiKey,
    options.format,
    logPrefix,
  );
  const fallbackPrefix = `${logPrefix}[fallback:${fallback.model}]`;
  let fallbackPromise: Promise<GeneratorCallResult | null> | null = null;
  const startFallback = (reason: string) => {
    if (!fallbackPromise) {
      console.error(
        `${logPrefix} ${reason} — racing fallback ${fallback.model}`,
      );
      fallbackPromise = tryOnce(
        fallback.baseUrl,
        fallback.model,
        fallback.apiKey,
        fallback.format,
        fallbackPrefix,
      );
    }
    return fallbackPromise;
  };

  const delayedFallbackPromise = new Promise<GeneratorCallResult | null>(
    (resolve) => {
      setTimeout(() => {
        void startFallback(
          `primary still pending after ${fallbackDelayMs}ms`,
        ).then(resolve);
      }, fallbackDelayMs);
    },
  );

  const first = await Promise.race([primaryPromise, delayedFallbackPromise]);
  if (first) return first;

  if (!fallbackPromise) {
    const alt = await startFallback('primary failed');
    if (alt) return alt;
    console.error(`${logPrefix} fallback also failed — giving up`);
    return null;
  }

  const [primary, alt] = await Promise.all([primaryPromise, fallbackPromise]);
  if (primary) return primary;
  if (alt) return alt;
  console.error(`${logPrefix} fallback also failed — giving up`);
  return null;
}

// --- Anthropic ---

async function callAnthropic(opts: {
  base: string;
  model: string;
  apiKey: string | undefined;
  systemPrompt: string;
  userMessage: string;
  toolName: string;
  toolDef: ToolDefinition;
  maxTokens: number;
  logPrefix: string;
  timeoutMs?: number;
}): Promise<GeneratorCallResult | null> {
  const url = `${opts.base}/v1/messages`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (opts.apiKey) headers['x-api-key'] = opts.apiKey;

  const body = {
    model: opts.model,
    max_tokens: opts.maxTokens,
    system: opts.systemPrompt,
    messages: [{ role: 'user', content: opts.userMessage }],
    tools: [opts.toolDef],
    tool_choice: { type: 'tool', name: opts.toolName },
  };

  const timeoutMs = opts.timeoutMs ?? 180_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.error(`${opts.logPrefix} LLM returned ${response.status} (anthropic)`);
      return null;
    }

    const data = await response.json() as {
      content?: Array<{ type: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    if (!data.content || !Array.isArray(data.content)) return null;

    const toolBlock = data.content.find(b => b.type === 'tool_use' && b.name === opts.toolName);
    if (!toolBlock?.input) return null;

    return {
      input: toolBlock.input,
      usage: {
        input_tokens: data.usage?.input_tokens ?? 0,
        output_tokens: data.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      console.error(`${opts.logPrefix} LLM request timed out after ${timeoutMs}ms`);
    } else {
      console.error(`${opts.logPrefix} LLM request failed:`, err);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// --- OpenAI ---

/**
 * Build an augmented system prompt that injects the JSON schema.
 * This serves as a fallback for models that don't support tool_choice.
 */
function buildJsonSystemPrompt(basePrompt: string, toolDef: ToolDefinition): string {
  const schemaStr = JSON.stringify(toolDef.input_schema, null, 2);
  return [
    basePrompt,
    '',
    'IMPORTANT: Your response MUST be a valid JSON object — nothing else.',
    'The JSON must conform to this schema:',
    '```json',
    schemaStr,
    '```',
    'Output only the raw JSON object. No explanation, no markdown outside the code fence.',
  ].join('\n');
}

/**
 * Try to extract a JSON object from a model response content string.
 * Handles raw JSON, markdown code fences (```json ... ``` or ``` ... ```).
 */
function extractJsonFromContent(content: string): Record<string, unknown> | null {
  const text = content.trim();

  // Try raw JSON first
  if (text.startsWith('{')) {
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch { /* fall through */ }
  }

  // Try markdown code block: ```json ... ``` or ``` ... ```
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]+?)```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as Record<string, unknown>;
    } catch { /* fall through */ }
  }

  // Try to find JSON-like substring as last resort
  const braceStart = text.indexOf('{');
  const braceEnd = text.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    try {
      return JSON.parse(text.slice(braceStart, braceEnd + 1)) as Record<string, unknown>;
    } catch { /* fall through */ }
  }

  return null;
}

async function callOpenAI(opts: {
  base: string;
  model: string;
  apiKey: string | undefined;
  systemPrompt: string;
  userMessage: string;
  toolName: string;
  toolDef: ToolDefinition;
  maxTokens: number;
  logPrefix: string;
  timeoutMs?: number;
}): Promise<GeneratorCallResult | null> {
  const url = `${opts.base}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;

  // Inject JSON schema into system prompt for models without tool_choice support
  const augmentedSystemPrompt = buildJsonSystemPrompt(opts.systemPrompt, opts.toolDef);

  // GPT-5+ and o-series models require max_completion_tokens instead of max_tokens
  const isNewOpenAIModel = /^(gpt-5|gpt-4\.5|o[1-9]|o3)/.test(opts.model);
  const body: Record<string, unknown> = {
    model: opts.model,
    ...(isNewOpenAIModel
      ? { max_completion_tokens: opts.maxTokens }
      : { max_tokens: opts.maxTokens }),
    messages: [
      { role: 'system', content: augmentedSystemPrompt },
      { role: 'user', content: opts.userMessage },
    ],
    // Include tools for models that support forced function calling (e.g. Claude via OpenAI proxy, GPT-4)
    // Models without tool support will ignore this and return JSON in content instead
    tools: [
      {
        type: 'function',
        function: {
          name: opts.toolDef.name,
          description: opts.toolDef.description,
          parameters: opts.toolDef.input_schema,
        },
      },
    ],
    tool_choice: { type: 'function', function: { name: opts.toolName } },
  };

  const timeoutMs = opts.timeoutMs ?? 180_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '(no body)');
      console.error(`${opts.logPrefix} LLM returned ${response.status} (openai): ${errBody}`);
      return null;
    }

    const data = await response.json() as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const message = data.choices?.[0]?.message;
    if (!message) return null;

    const usage = {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    };

    // Path 1: model supports tool_calls
    const toolCall = message.tool_calls?.[0];
    if (toolCall?.function?.arguments) {
      try {
        const input = JSON.parse(toolCall.function.arguments) as Record<string, unknown>;
        return { input, usage };
      } catch {
        console.error(`${opts.logPrefix} Failed to parse tool_calls arguments`);
      }
    }

    // Path 2: model returned JSON in content (fallback for Gemini, etc.)
    if (message.content) {
      const input = extractJsonFromContent(message.content);
      if (input) {
        return { input, usage };
      }
      console.error(`${opts.logPrefix} Could not extract JSON from content`);
    }

    console.error(`${opts.logPrefix} No tool_calls and no parseable content in response`);
    return null;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      console.error(`${opts.logPrefix} LLM request timed out after ${timeoutMs}ms`);
    } else {
      console.error(`${opts.logPrefix} LLM request failed:`, err);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

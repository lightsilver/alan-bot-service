/**
 * Dual-format LLM adapter — supports both Anthropic and OpenAI API conventions.
 * Provides unified call interface for System 1 (tool_use) and System 2 (streaming).
 */

import type { SamplerParams } from '../coordinator/system2/types.js';
import { buildOpenAITokenParams } from './openai-token-params.js';
import {
  inferProviderFromApiFormat,
  type ProviderApiFormat,
  type ProviderName,
  type ProviderUsageShape,
} from './provider-catalog.js';

export type ApiFormat = 'anthropic' | 'openai';

export interface LLMAttribution {
  provider: ProviderName;
  apiFormat: ProviderApiFormat;
  usageShape: ProviderUsageShape;
  model: string;
  baseUrl: string;
}

function buildLLMAttribution(context: {
  format: ApiFormat;
  model: string;
  baseUrl: string;
}): LLMAttribution {
  const provider = inferProviderFromApiFormat(context.format);
  return {
    provider: provider.provider,
    apiFormat: provider.apiFormat,
    usageShape: provider.usageShape,
    model: context.model,
    baseUrl: context.baseUrl,
  };
}

// ── Anthropic tool schema → OpenAI function schema ──

interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

interface OpenAIFunction {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

function resolveApiPath(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedBase.endsWith('/v1') && normalizedPath.startsWith('/v1/')) {
    return `${normalizedBase}${normalizedPath.slice(3)}`;
  }
  // BytePlus ModelArk exposes OpenAI-compatible chat APIs under `/api/v3/chat/completions`
  // instead of `/api/v3/v1/chat/completions`.
  if (/\/api\/v\d+$/.test(normalizedBase) && normalizedPath.startsWith('/v1/')) {
    return `${normalizedBase}${normalizedPath.slice(3)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

function sanitizeOpenAIToolSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeOpenAIToolSchema);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    out[key] = sanitizeOpenAIToolSchema(entry);
  }
  // Gemini OpenAI-compatible tool schema rejects non-string enum values.
  // Keep numeric constraints via `type`, but drop enum when it contains non-strings.
  if (Array.isArray(out.enum) && out.enum.some(item => typeof item !== 'string')) {
    delete out.enum;
  }
  return out;
}

function anthropicToolToOpenAI(tool: AnthropicTool): OpenAIFunction {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: sanitizeOpenAIToolSchema(tool.input_schema) as Record<string, unknown>,
    },
  };
}

function modelSupportsOpenAIThinkingToggle(model: string): boolean {
  return /qwen3|glm-4\.7/i.test(model);
}

function resolveOpenAIThinkingFlag(model: string): boolean | undefined {
  // S2 policy: keep provider-side "thinking" off by default for models that
  // expose an OpenAI-compatible toggle, so visible token streaming is not held
  // behind long reasoning_content phases. Models that reject this non-standard
  // field must continue receiving no flag at all.
  if (!modelSupportsOpenAIThinkingToggle(model)) return undefined;

  const override = process.env.ALAN_S2_ENABLE_THINKING;
  if (override === 'true') return true;
  if (override === 'false') return false;
  return false;
}

// ── Non-streaming call (System 1: tool_use) ──

export interface ToolCallResult {
  type: 'tool_use';
  name: string;
  input: Record<string, unknown>;
}

export interface TextResult {
  type: 'text';
  text: string;
}

export type ContentBlock = ToolCallResult | TextResult;

export interface NonStreamingResult {
  content: ContentBlock[];
}

export interface NonStreamingDiagnostic {
  kind: 'http_error' | 'abort_error' | 'network_error';
  status?: number;
  body?: string;
  format: ApiFormat;
  provider: ProviderName;
  usageShape: ProviderUsageShape;
  model: string;
  baseUrl: string;
  message: string;
}

export interface NonStreamingDetailedResult {
  result: NonStreamingResult | null;
  error: NonStreamingDiagnostic | null;
}

class LLMHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly format: ApiFormat;
  readonly model: string;
  readonly baseUrl: string;

  constructor(opts: {
    status: number;
    body: string;
    format: ApiFormat;
    model: string;
    baseUrl: string;
  }) {
    super(`${opts.format} HTTP ${opts.status}: ${opts.body.slice(0, 500)}`);
    this.name = 'LLMHttpError';
    this.status = opts.status;
    this.body = opts.body;
    this.format = opts.format;
    this.model = opts.model;
    this.baseUrl = opts.baseUrl;
  }
}

function toDiagnostic(
  err: unknown,
  context: { format: ApiFormat; model: string; baseUrl: string },
): NonStreamingDiagnostic {
  const attribution = buildLLMAttribution(context);
  if (err instanceof LLMHttpError) {
    return {
      kind: 'http_error',
      status: err.status,
      body: err.body,
      format: err.format,
      provider: attribution.provider,
      usageShape: attribution.usageShape,
      model: err.model,
      baseUrl: err.baseUrl,
      message: err.message,
    };
  }

  if (err instanceof Error && err.name === 'AbortError') {
    return {
      kind: 'abort_error',
      format: context.format,
      provider: attribution.provider,
      usageShape: attribution.usageShape,
      model: context.model,
      baseUrl: context.baseUrl,
      message: `${context.format} request aborted`,
    };
  }

  return {
    kind: 'network_error',
    format: context.format,
    provider: attribution.provider,
    usageShape: attribution.usageShape,
    model: context.model,
    baseUrl: context.baseUrl,
    message: err instanceof Error ? err.message : String(err),
  };
}

export async function callLLMDetailed(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  format: ApiFormat;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  tools?: AnthropicTool[];
  toolChoice?: { type: string };
  timeoutMs?: number;
}): Promise<NonStreamingDetailedResult> {
  const {
    format,
    baseUrl,
    apiKey,
    model,
    system,
    messages,
    maxTokens,
    tools,
    toolChoice,
    timeoutMs = 30_000,
  } = opts;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = format === 'anthropic'
      ? await callAnthropic({
        baseUrl,
        apiKey,
        model,
        system,
        messages,
        maxTokens,
        tools,
        toolChoice,
        signal: controller.signal,
      })
      : await callOpenAI({
        baseUrl,
        apiKey,
        model,
        system,
        messages,
        maxTokens,
        tools,
        toolChoice,
        signal: controller.signal,
      });

    return { result, error: null };
  } catch (err) {
    return {
      result: null,
      error: toDiagnostic(err, { format, model, baseUrl }),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function callLLM(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  format: ApiFormat;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  tools?: AnthropicTool[];
  toolChoice?: { type: string };
  timeoutMs?: number;
}): Promise<NonStreamingResult | null> {
  const detailed = await callLLMDetailed(opts);
  return detailed.result;
}

async function callAnthropic(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  tools?: AnthropicTool[];
  toolChoice?: { type: string };
  signal: AbortSignal;
}): Promise<NonStreamingResult | null> {
  const url = resolveApiPath(opts.baseUrl, '/v1/messages');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (opts.apiKey) headers['x-api-key'] = opts.apiKey;

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens,
    system: opts.system,
    messages: opts.messages,
  };
  if (opts.tools) body.tools = opts.tools;
  if (opts.toolChoice) body.tool_choice = opts.toolChoice;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!response.ok) {
    throw new LLMHttpError({
      status: response.status,
      body: await response.text().catch(() => ''),
      format: 'anthropic',
      model: opts.model,
      baseUrl: opts.baseUrl,
    });
  }

  const data = await response.json() as {
    content?: Array<{ type: string; name?: string; input?: Record<string, unknown>; text?: string }>;
  };
  if (!data.content) return null;

  const content: ContentBlock[] = data.content.map(block => {
    if (block.type === 'tool_use' && block.name && block.input) {
      return { type: 'tool_use' as const, name: block.name, input: block.input };
    }
    return { type: 'text' as const, text: block.text ?? '' };
  });

  return { content };
}

async function callOpenAI(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  tools?: AnthropicTool[];
  toolChoice?: { type: string };
  signal: AbortSignal;
}): Promise<NonStreamingResult | null> {
  const url = resolveApiPath(opts.baseUrl, '/v1/chat/completions');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;

  // Convert messages: prepend system as a system message
  const openaiMessages = [
    { role: 'system', content: opts.system },
    ...opts.messages,
  ];

  const body: Record<string, unknown> = {
    model: opts.model,
    ...buildOpenAITokenParams(opts.model, opts.maxTokens),
    messages: openaiMessages,
  };
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map(anthropicToolToOpenAI);
    // For System1 stability, force a function call whenever tools are provided.
    // Most OpenAI-compatible providers accept "required"; keep "none" explicit.
    body.tool_choice = opts.toolChoice?.type === 'none' ? 'none' : 'required';
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!response.ok) {
    throw new LLMHttpError({
      status: response.status,
      body: await response.text().catch(() => ''),
      format: 'openai',
      model: opts.model,
      baseUrl: opts.baseUrl,
    });
  }

  const data = await response.json() as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          function: { name: string; arguments: unknown };
        }>;
      };
    }>;
  };

  const choice = data.choices?.[0]?.message;
  if (!choice) return null;

  const content: ContentBlock[] = [];

  // Text content
  if (choice.content) {
    content.push({ type: 'text', text: choice.content });
  }

  // Tool calls → convert to Anthropic-style tool_use blocks
  if (choice.tool_calls) {
    for (const tc of choice.tool_calls) {
      const args = tc.function.arguments;
      try {
        let input: Record<string, unknown> | null = null;
        if (typeof args === 'string') {
          input = JSON.parse(args) as Record<string, unknown>;
        } else if (args && typeof args === 'object' && !Array.isArray(args)) {
          input = args as Record<string, unknown>;
        }
        if (!input) continue;
        content.push({ type: 'tool_use', name: tc.function.name, input });
      } catch {
        // Malformed function arguments — skip
      }
    }
  }

  return { content };
}

// ── Streaming call (System 2: text generation) ──

export interface StreamChunk {
  type: 'text_delta' | 'reasoning_delta' | 'stop' | 'error';
  text?: string;
  usage?: { input_tokens: number; output_tokens: number };
  finishReason?: string;
  attribution?: LLMAttribution;
}

export interface StreamResult {
  text: string;
  stream: AsyncIterable<StreamChunk>;
  usage: { input_tokens: number; output_tokens: number };
  finishReason: string | undefined;
  attribution: LLMAttribution;
}

export async function callLLMStream(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  format: ApiFormat;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  sampler?: SamplerParams;
  timeoutMs?: number;
}): Promise<StreamResult> {
  const { format, baseUrl, apiKey, model, system, messages, maxTokens, sampler, timeoutMs = 180_000 } = opts;
  const attribution = buildLLMAttribution({ format, model, baseUrl });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (format === 'anthropic') {
      const result = await streamAnthropic({ baseUrl, apiKey, model, system, messages, maxTokens, sampler, signal: controller.signal });
      // Wrap stream to clear timeout when done
      const origStream = result.stream;
      result.stream = (async function* () {
        try {
          for await (const chunk of origStream) yield chunk;
        } finally {
          clearTimeout(timeoutId);
        }
      })();
      result.attribution = attribution;
      return result;
    } else {
      const result = await streamOpenAI({ baseUrl, apiKey, model, system, messages, maxTokens, sampler, signal: controller.signal });
      const origStream = result.stream;
      result.stream = (async function* () {
        try {
          for await (const chunk of origStream) yield chunk;
        } finally {
          clearTimeout(timeoutId);
        }
      })();
      result.attribution = attribution;
      return result;
    }
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

async function streamAnthropic(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  sampler?: SamplerParams;
  signal: AbortSignal;
}): Promise<StreamResult> {
  const attribution = buildLLMAttribution({
    format: 'anthropic',
    model: opts.model,
    baseUrl: opts.baseUrl,
  });
  const url = resolveApiPath(opts.baseUrl, '/v1/messages');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (opts.apiKey) headers['x-api-key'] = opts.apiKey;

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens,
    system: opts.system,
    messages: opts.messages,
    stream: true,
  };
  if (opts.sampler) {
    if (opts.sampler.temperature !== undefined) body.temperature = opts.sampler.temperature;
    if (opts.sampler.top_p !== undefined) body.top_p = opts.sampler.top_p;
    if (opts.sampler.top_k !== undefined) body.top_k = opts.sampler.top_k;
    if (opts.sampler.frequency_penalty !== undefined) body.frequency_penalty = opts.sampler.frequency_penalty;
    if (opts.sampler.presence_penalty !== undefined) body.presence_penalty = opts.sampler.presence_penalty;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Anthropic HTTP ${response.status}: ${errBody.slice(0, 500)}`);
  }
  if (!response.body) throw new Error('Anthropic response has no body');

  let fullText = '';
  let usage = { input_tokens: 0, output_tokens: 0 };
  let finishReason: string | undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  async function* parseSSE(): AsyncGenerator<StreamChunk> {
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return;
          try {
            const event = JSON.parse(data);
            if (event.type === 'content_block_delta' && event.delta?.type === 'thinking_delta') {
              const text = event.delta.thinking ?? '';
              if (text) yield { type: 'reasoning_delta', text };
            }
            if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
              const text = event.delta.text ?? '';
              fullText += text;
              yield { type: 'text_delta', text };
            }
            if (event.type === 'message_delta') {
              if (event.usage) {
                usage.output_tokens = event.usage.output_tokens ?? usage.output_tokens;
              }
              if (typeof event.delta?.stop_reason === 'string') {
                finishReason = event.delta.stop_reason;
              }
            }
            if (event.type === 'message_start' && event.message?.usage) {
              usage.input_tokens = event.message.usage.input_tokens ?? 0;
            }
            if (event.type === 'message_stop') {
              yield { type: 'stop', usage: { ...usage }, finishReason, attribution };
              return;
            }
          } catch { /* skip malformed */ }
        }
      }
    } finally {
      reader.releaseLock();
    }
    yield { type: 'stop', usage: { ...usage }, finishReason, attribution };
  }

  const stream = parseSSE();
  return {
    get text() { return fullText; },
    stream,
    get usage() { return { ...usage }; },
    get finishReason() { return finishReason; },
    attribution,
  } as StreamResult;
}

async function streamOpenAI(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  sampler?: SamplerParams;
  signal: AbortSignal;
}): Promise<StreamResult> {
  const attribution = buildLLMAttribution({
    format: 'openai',
    model: opts.model,
    baseUrl: opts.baseUrl,
  });
  const url = resolveApiPath(opts.baseUrl, '/v1/chat/completions');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;

  const openaiMessages = [
    { role: 'system', content: opts.system },
    ...opts.messages,
  ];

  const body: Record<string, unknown> = {
    model: opts.model,
    ...buildOpenAITokenParams(opts.model, opts.maxTokens),
    messages: openaiMessages,
    stream: true,
  };
  // Only send provider-specific thinking toggles to model families that
  // actually support them. GPT-5/o-series reject `enable_thinking`.
  const enableThinking = resolveOpenAIThinkingFlag(opts.model);
  if (enableThinking !== undefined) {
    body.enable_thinking = enableThinking;
  }
  if (opts.sampler) {
    if (opts.sampler.temperature !== undefined) body.temperature = opts.sampler.temperature;
    if (opts.sampler.top_p !== undefined) body.top_p = opts.sampler.top_p;
    if (opts.sampler.frequency_penalty !== undefined) body.frequency_penalty = opts.sampler.frequency_penalty;
    if (opts.sampler.presence_penalty !== undefined) body.presence_penalty = opts.sampler.presence_penalty;
    // OpenAI doesn't support top_k natively — skip it
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`OpenAI HTTP ${response.status}: ${errBody.slice(0, 500)}`);
  }
  if (!response.body) throw new Error('OpenAI response has no body');

  let fullText = '';
  let usage = { input_tokens: 0, output_tokens: 0 };
  let finishReason: string | undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  async function* parseSSE(): AsyncGenerator<StreamChunk> {
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') {
            yield { type: 'stop', usage: { ...usage }, finishReason, attribution };
            return;
          }
          try {
            const event = JSON.parse(data);
            // OpenAI streaming: choices[0].delta.content
            const choice = event.choices?.[0];
            const delta = choice?.delta;
            if (typeof delta?.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
              yield { type: 'reasoning_delta', text: delta.reasoning_content };
            }
            if (delta?.content) {
              fullText += delta.content;
              yield { type: 'text_delta', text: delta.content };
            }
            // Usage info (some OpenAI-compat providers include it)
            if (event.usage) {
              usage.input_tokens = event.usage.prompt_tokens ?? usage.input_tokens;
              usage.output_tokens = event.usage.completion_tokens ?? usage.output_tokens;
            }
            // Capture finish_reason but do NOT terminate — some OpenAI-compatible providers
            // emit finish_reason before trailing deltas or before the final [DONE] sentinel.
            // Continue reading until [DONE] or EOF so fullText stays aligned with streamed text.
            if (typeof choice?.finish_reason === 'string') {
              finishReason = choice.finish_reason;
            }
          } catch { /* skip malformed */ }
        }
      }
    } finally {
      reader.releaseLock();
    }
    yield { type: 'stop', usage: { ...usage }, finishReason, attribution };
  }

  const stream = parseSSE();
  return {
    get text() { return fullText; },
    stream,
    get usage() { return { ...usage }; },
    get finishReason() { return finishReason; },
    attribution,
  } as StreamResult;
}

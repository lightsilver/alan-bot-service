/**
 * Dual-format LLM adapter — supports both Anthropic and OpenAI API conventions.
 * Provides unified call interface for System 1 (tool_use) and System 2 (streaming).
 */

import type { SamplerParams } from '../coordinator/system2/types.js';

export type ApiFormat = 'anthropic' | 'openai';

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

function anthropicToolToOpenAI(tool: AnthropicTool): OpenAIFunction {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.input_schema,
    },
  };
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
  const { format, baseUrl, apiKey, model, system, messages, maxTokens, tools, toolChoice, timeoutMs = 30_000 } = opts;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (format === 'anthropic') {
      return await callAnthropic({ baseUrl, apiKey, model, system, messages, maxTokens, tools, toolChoice, signal: controller.signal });
    } else {
      return await callOpenAI({ baseUrl, apiKey, model, system, messages, maxTokens, tools, toolChoice, signal: controller.signal });
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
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
  const url = `${opts.baseUrl.replace(/\/$/, '')}/v1/messages`;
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
  if (!response.ok) return null;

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
  const url = `${opts.baseUrl.replace(/\/$/, '')}/v1/chat/completions`;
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
    max_tokens: opts.maxTokens,
    messages: openaiMessages,
  };
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map(anthropicToolToOpenAI);
    if (opts.toolChoice) {
      // Anthropic tool_choice { type: 'auto' } → OpenAI 'auto'
      body.tool_choice = opts.toolChoice.type === 'auto' ? 'auto' : 'required';
    }
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!response.ok) return null;

  const data = await response.json() as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          function: { name: string; arguments: string };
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
      try {
        const input = JSON.parse(tc.function.arguments) as Record<string, unknown>;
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
  type: 'text_delta' | 'stop' | 'error';
  text?: string;
  usage?: { input_tokens: number; output_tokens: number };
}

export interface StreamResult {
  text: string;
  stream: AsyncIterable<StreamChunk>;
  usage: { input_tokens: number; output_tokens: number };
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
  const url = `${opts.baseUrl.replace(/\/$/, '')}/v1/messages`;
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
            if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
              const text = event.delta.text ?? '';
              fullText += text;
              yield { type: 'text_delta', text };
            }
            if (event.type === 'message_delta' && event.usage) {
              usage.output_tokens = event.usage.output_tokens ?? usage.output_tokens;
            }
            if (event.type === 'message_start' && event.message?.usage) {
              usage.input_tokens = event.message.usage.input_tokens ?? 0;
            }
            if (event.type === 'message_stop') {
              yield { type: 'stop', usage: { ...usage } };
              return;
            }
          } catch { /* skip malformed */ }
        }
      }
    } finally {
      reader.releaseLock();
    }
    yield { type: 'stop', usage: { ...usage } };
  }

  const stream = parseSSE();
  return {
    get text() { return fullText; },
    stream,
    get usage() { return { ...usage }; },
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
  const url = `${opts.baseUrl.replace(/\/$/, '')}/v1/chat/completions`;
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
    max_tokens: opts.maxTokens,
    messages: openaiMessages,
    stream: true,
  };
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
            yield { type: 'stop', usage: { ...usage } };
            return;
          }
          try {
            const event = JSON.parse(data);
            // OpenAI streaming: choices[0].delta.content
            const delta = event.choices?.[0]?.delta;
            if (delta?.content) {
              fullText += delta.content;
              yield { type: 'text_delta', text: delta.content };
            }
            // Usage info (some OpenAI-compat providers include it)
            if (event.usage) {
              usage.input_tokens = event.usage.prompt_tokens ?? usage.input_tokens;
              usage.output_tokens = event.usage.completion_tokens ?? usage.output_tokens;
            }
            // Finish reason
            if (event.choices?.[0]?.finish_reason) {
              yield { type: 'stop', usage: { ...usage } };
              return;
            }
          } catch { /* skip malformed */ }
        }
      }
    } finally {
      reader.releaseLock();
    }
    yield { type: 'stop', usage: { ...usage } };
  }

  const stream = parseSSE();
  return {
    get text() { return fullText; },
    stream,
    get usage() { return { ...usage }; },
  } as StreamResult;
}

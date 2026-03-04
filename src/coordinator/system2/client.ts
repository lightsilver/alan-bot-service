/**
 * System 2 LLM client — streaming reply generation.
 * PRD v6.0 §3.3
 *
 * Uses the dual-format LLM adapter to support both Anthropic and OpenAI providers.
 *
 * Degradation:
 * - Timeout → retry once → return hesitate text ("...")
 * - Unreachable → return preset short reply
 */

import type { System2Config, System2StreamChunk, System2Result } from './types.js';
import { callLLMStream } from '../../llm/adapter.js';

interface AssembledPrompt {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

const DEFAULT_SYSTEM2_TIMEOUT_MS = 20_000;
const KAOMOJI_DEGRADE_TEXTS = ['( -_- )', '( ¯‿¯ )', '( -_- ) zzz', '( ￣^￣ )', '(╯-╰)', '( ×ω× )'];

function resolveDegradeText(style?: 'legacy' | 'kaomoji'): string {
  if (style === 'kaomoji') {
    return KAOMOJI_DEGRADE_TEXTS[Math.floor(Math.random() * KAOMOJI_DEGRADE_TEXTS.length)];
  }
  return '...';
}

/**
 * Call System 2 LLM with streaming.
 * Returns an async iterator of chunks + final text accumulator.
 */
export async function callSystem2(
  prompt: AssembledPrompt,
  config: System2Config,
): Promise<System2Result> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await doCall(prompt, config);
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        console.warn('[system2] First attempt failed, retrying...', err);
      }
    }
  }

  // Degradation: default legacy hesitate contract is "..."; kaomoji is opt-in.
  console.error('[system2] All attempts failed, degrading to hesitate', lastError);
  const hesitateText = resolveDegradeText(config.degradeStyle);
  return {
    text: hesitateText,
    stream: (async function* () {
      yield { type: 'text_delta' as const, text: hesitateText };
      yield { type: 'stop' as const, usage: { input_tokens: 0, output_tokens: 1 } };
    })(),
    usage: { input_tokens: 0, output_tokens: 1 },
  };
}

async function doCall(
  prompt: AssembledPrompt,
  config: System2Config,
): Promise<System2Result> {
  const format = config.apiFormat ?? 'anthropic';

  const result = await callLLMStream({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    format,
    system: prompt.system,
    messages: prompt.messages,
    maxTokens: config.maxTokens,
    sampler: config.sampler,
    timeoutMs: config.timeoutMs ?? DEFAULT_SYSTEM2_TIMEOUT_MS,
  });

  // Re-wrap the stream to match System2StreamChunk type
  async function* adaptStream(): AsyncGenerator<System2StreamChunk> {
    for await (const chunk of result.stream) {
      yield chunk as System2StreamChunk;
    }
  }

  return {
    get text() { return result.text; },
    stream: adaptStream(),
    get usage() { return result.usage; },
  } as System2Result;
}

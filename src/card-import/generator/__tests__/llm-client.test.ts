import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  callGeneratorLLM,
  resolveImportLLMConfig,
} from '../llm-client.js';

const toolDef = {
  name: 'extract_character_fields',
  description: 'Extract fields',
  input_schema: {
    type: 'object' as const,
    required: ['name'],
    properties: {
      name: { type: 'string' },
    },
  },
};

describe('generator LLM client', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('races fallback when an OpenAI-compatible primary request stays pending', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn(
      async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ) => {
        const url = String(input);
        if (url.startsWith('https://primary.example')) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '{"name":"Fallback Luna"}',
                },
              },
            ],
            usage: {
              prompt_tokens: 11,
              completion_tokens: 7,
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = callGeneratorLLM({
      baseUrl: 'https://primary.example',
      model: 'slow-model',
      apiKey: 'primary-key',
      format: 'openai',
      timeoutMs: 1_000,
      fallbackDelayMs: 25,
      fallback: {
        baseUrl: 'https://fallback.example',
        model: 'fallback-model',
        apiKey: 'fallback-key',
        format: 'openai',
      },
      systemPrompt: 'Extract.',
      userMessage: 'Luna',
      toolName: 'extract_character_fields',
      toolDef,
      logPrefix: '[test]',
    });

    await vi.advanceTimersByTimeAsync(25);
    const result = await resultPromise;

    expect(result?.input).toEqual({ name: 'Fallback Luna' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://primary.example/chat/completions',
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://fallback.example/chat/completions',
    );
  });

  it('lets fallback config reuse the primary import API key when no fallback key is set', () => {
    const config = resolveImportLLMConfig({
      import_llm_base_url: 'https://primary.example',
      import_llm_model: 'primary-model',
      import_llm_api_key: 'primary-key',
      import_llm_api_format: 'openai',
      import_llm_fallback_base_url: 'https://fallback.example',
      import_llm_fallback_model: 'fallback-model',
    });

    expect(config.fallback).toMatchObject({
      baseUrl: 'https://fallback.example',
      model: 'fallback-model',
      apiKey: 'primary-key',
      format: 'openai',
    });
  });
});

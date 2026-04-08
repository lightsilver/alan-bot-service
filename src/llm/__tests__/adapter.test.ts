import { afterEach, describe, expect, it, vi } from 'vitest';
import { callLLM, callLLMDetailed, callLLMStream } from '../adapter.js';

function makeSSEBody(events: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(event));
      }
      controller.close();
    },
  });
}

describe('llm adapter (openai path)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('converts openai tool_calls into anthropic-style tool_use blocks', async () => {
    let receivedBody: Record<string, unknown> | null = null;
    vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      expect(req.url).toContain('/v1/chat/completions');
      receivedBody = JSON.parse(await req.text()) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'ok',
                tool_calls: [
                  {
                    function: {
                      name: 'process_event',
                      arguments: {
                        event_classification: { type: 'user_message', importance: 0.6 },
                        emotional_interpretation: { joy: 0.1 },
                        cognitive_projection: 'test',
                        wi_expansion: [],
                        impulse_narrative: 'n/a',
                        memory_consolidation: { should_save: false, summary: '' },
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const result = await callLLM({
      baseUrl: 'http://mock-openai.local',
      apiKey: 'sk-test-123',
      model: 'gpt-4o-mini',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
      tools: [
        {
          name: 'process_event',
          description: 'Process event',
          input_schema: {
            type: 'object',
            properties: {
              importance: {
                type: 'number',
                enum: [0, 0.3, 0.6, 1],
              },
            },
          },
        },
      ],
      toolChoice: { type: 'auto' },
    });

    expect(result).not.toBeNull();
    const body = (receivedBody ?? {}) as Record<string, unknown>;
    expect(body.tool_choice).toBe('required');
    expect(Array.isArray(body.tools)).toBe(true);
    const firstTool = (body.tools as Array<Record<string, unknown>>)[0];
    const params = firstTool?.function
      ? (firstTool.function as Record<string, unknown>).parameters as Record<string, unknown>
      : {};
    const props = (params.properties as Record<string, unknown>) ?? {};
    const importance = (props.importance as Record<string, unknown>) ?? {};
    expect(importance.enum).toBeUndefined();
    expect(result?.content[0]).toEqual({ type: 'text', text: 'ok' });
    expect(result?.content[1]).toMatchObject({
      type: 'tool_use',
      name: 'process_event',
    });
  });

  it('uses BytePlus ModelArk chat path when baseUrl ends with /api/v3', async () => {
    vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      expect(req.url).toBe('https://ark.cn-beijing.volces.com/api/v3/chat/completions');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: {
                      name: 'process_event',
                      arguments: {
                        event_classification: { type: 'user_message', importance: 0.6 },
                        emotional_interpretation: { joy: 0.1 },
                        cognitive_projection: 'test',
                        wi_expansion: [],
                        impulse_narrative: 'n/a',
                        memory_consolidation: { should_save: false, summary: '' },
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const result = await callLLM({
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      apiKey: 'ark-test',
      model: 'ep-test',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
      tools: [
        {
          name: 'process_event',
          description: 'Process event',
          input_schema: { type: 'object', properties: {} },
        },
      ],
      toolChoice: { type: 'auto' },
    });

    expect(result?.content[0]).toMatchObject({
      type: 'tool_use',
      name: 'process_event',
    });
  });

  it('skips malformed openai tool_call arguments', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: {
                      name: 'process_event',
                      arguments: '{invalid json',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ));

    const result = await callLLM({
      baseUrl: 'http://mock-openai.local',
      model: 'gpt-4o-mini',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
      tools: [
        {
          name: 'process_event',
          description: 'Process event',
          input_schema: { type: 'object', properties: {} },
        },
      ],
      toolChoice: { type: 'auto' },
    });

    expect(result).not.toBeNull();
    expect(result?.content).toEqual([]);
  });

  it('returns structured diagnostics for non-streaming openai http failures', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          error: {
            message: 'upstream bad gateway',
          },
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      ));

    const result = await callLLMDetailed({
      baseUrl: 'http://mock-openai.local',
      model: 'gpt-4o-mini',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
    });

    expect(result.result).toBeNull();
    expect(result.error).toMatchObject({
      kind: 'http_error',
      status: 502,
      format: 'openai',
      provider: 'openai',
      usageShape: 'openai',
      model: 'gpt-4o-mini',
    });
    expect(result.error?.body).toContain('upstream bad gateway');
  });

  it('parses openai streaming SSE deltas and usage', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(
        makeSSEBody([
          'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":" world"}}],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        },
      ));

    const result = await callLLMStream({
      baseUrl: 'http://mock-openai.local',
      model: 'gpt-4o-mini',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
    });

    const chunks: Array<{
      type: string;
      text?: string;
      usage?: { input_tokens: number; output_tokens: number };
      attribution?: { provider: string; apiFormat: string; usageShape: string; model: string };
    }> = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    const deltas = chunks.filter((chunk) => chunk.type === 'text_delta');
    expect(deltas).toHaveLength(2);
    expect(deltas.map((chunk) => chunk.text ?? '').join('')).toBe('Hello world');

    const stop = chunks.find((chunk) => chunk.type === 'stop');
    expect(stop).toBeDefined();
    expect(stop?.usage).toEqual({ input_tokens: 11, output_tokens: 3 });
    expect(stop?.attribution).toMatchObject({
      provider: 'openai',
      apiFormat: 'openai',
      usageShape: 'openai',
      model: 'gpt-4o-mini',
    });
    expect(result.text).toBe('Hello world');
    expect(result.attribution).toMatchObject({
      provider: 'openai',
      apiFormat: 'openai',
      usageShape: 'openai',
      model: 'gpt-4o-mini',
    });
  });


  it('keeps reading openai stream after finish_reason until DONE so trailing deltas are not lost', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(
        makeSSEBody([
          'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n\n',
          'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        },
      ));

    const result = await callLLMStream({
      baseUrl: 'http://mock-openai.local',
      model: 'gpt-4o-mini',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
    });

    const chunks: Array<{
      type: string;
      text?: string;
      usage?: { input_tokens: number; output_tokens: number };
      attribution?: { provider: string; apiFormat: string; usageShape: string; model: string };
    }> = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    const deltas = chunks.filter((chunk) => chunk.type === 'text_delta');
    expect(deltas.map((chunk) => chunk.text ?? '').join('')).toBe('Hello world');
    expect(result.text).toBe('Hello world');
    const stopChunks = chunks.filter((chunk) => chunk.type === 'stop');
    expect(stopChunks).toHaveLength(1);
    expect(stopChunks[0]?.usage).toEqual({ input_tokens: 11, output_tokens: 3 });
    expect(stopChunks[0]?.attribution).toMatchObject({
      provider: 'openai',
      apiFormat: 'openai',
      usageShape: 'openai',
      model: 'gpt-4o-mini',
    });
  });
  it('uses max_completion_tokens and omits enable_thinking for gpt-5 streaming requests', async () => {
    let receivedBody: Record<string, unknown> | null = null;
    const previousThinkingOverride = process.env.ALAN_S2_ENABLE_THINKING;
    process.env.ALAN_S2_ENABLE_THINKING = 'false';

    vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      receivedBody = JSON.parse(await req.text()) as Record<string, unknown>;
      return new Response(
        makeSSEBody([
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }
      );
    });

    try {
      const result = await callLLMStream({
        baseUrl: 'http://mock-openai.local',
        model: 'gpt-5.4',
        format: 'openai',
        system: 'system',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 64,
      });

      for await (const _chunk of result.stream) {
        // Consume the stream so the request fully completes.
      }
    } finally {
      if (previousThinkingOverride === undefined) {
        delete process.env.ALAN_S2_ENABLE_THINKING;
      } else {
        process.env.ALAN_S2_ENABLE_THINKING = previousThinkingOverride;
      }
    }

    const body = (receivedBody ?? {}) as Record<string, unknown>;
    expect(body.max_completion_tokens).toBe(64);
    expect(body.max_tokens).toBeUndefined();
    expect(body.enable_thinking).toBeUndefined();
  });

  it('disables thinking for GLM-4.7 streaming requests by default', async () => {
    let receivedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      async (input: Request | URL | string, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        receivedBody = JSON.parse(await req.text()) as Record<string, unknown>;
        return new Response(
          makeSSEBody([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: { content: 'Hello' },
                  finish_reason: null,
                },
              ],
            })}\n`,
            'data: [DONE]\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
    );

    const result = await callLLMStream({
      baseUrl: 'http://mock-openai.local',
      apiKey: 'sk-test-123',
      model: 'Pro/zai-org/GLM-4.7',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
    });

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      if (chunk.type === 'text_delta' && chunk.text) {
        chunks.push(chunk.text);
      }
    }

    const body = (receivedBody ?? {}) as Record<string, unknown>;
    expect(body.enable_thinking).toBe(false);
    expect(chunks.join('')).toBe('Hello');
  });

  it('disables thinking for Qwen3 streaming requests by default', async () => {
    let receivedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      async (input: Request | URL | string, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        receivedBody = JSON.parse(await req.text()) as Record<string, unknown>;
        return new Response(
          makeSSEBody([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: { content: 'Hi' },
                  finish_reason: null,
                },
              ],
            })}\n`,
            'data: [DONE]\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
    );

    const result = await callLLMStream({
      baseUrl: 'http://mock-openai.local',
      apiKey: 'sk-test-123',
      model: 'Qwen3-32B',
      format: 'openai',
      system: 'system',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 128,
    });

    const chunks: string[] = [];
    for await (const chunk of result.stream) {
      if (chunk.type === 'text_delta' && chunk.text) {
        chunks.push(chunk.text);
      }
    }

    const body = (receivedBody ?? {}) as Record<string, unknown>;
    expect(body.enable_thinking).toBe(false);
    expect(chunks.join('')).toBe('Hi');
  });
});

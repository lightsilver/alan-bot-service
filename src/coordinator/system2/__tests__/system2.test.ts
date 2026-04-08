import { describe, it, expect, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import { callSystem2 } from '../client.js';
import type { System2Config, System2StreamChunk } from '../types.js';

// --- Helpers ---

function sseLines(events: Array<{ type: string; data: Record<string, unknown> }>): string {
  return events
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify({ type: e.type, ...e.data })}`)
    .join('\n\n') + '\n\n';
}

function makeConfig(
  baseUrl: string,
  degradeStyle?: 'legacy' | 'kaomoji',
): System2Config {
  return {
    baseUrl,
    model: 'test-model',
    maxTokens: 100,
    degradeStyle,
  };
}

const prompt = {
  system: 'You are a test assistant.',
  messages: [{ role: 'user' as const, content: 'Hello' }],
};

function installFetchMock(app: Hono, baseUrl: string): void {
  vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const target = `${url.protocol}//${url.host}`;
    if (target !== baseUrl) {
      throw new TypeError('fetch failed');
    }
    const proxied = new Request(`http://local${url.pathname}${url.search}`, request);
    return app.request(proxied);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// --- Tests ---

describe('callSystem2', () => {
  const kaomojiSet = new Set([
    '( -_- )',
    '( ¯‿¯ )',
    '( -_- ) zzz',
    '( ￣^￣ )',
    '(╯-╰)',
    '( ×ω× )',
  ]);

  it('streams text deltas correctly', async () => {
    const BASE_URL = 'http://mock-s2-1.local';
    const app = new Hono();
    app.post('/v1/messages', (c) => {
      const body = sseLines([
        { type: 'message_start', data: { message: { usage: { input_tokens: 10 } } } },
        { type: 'content_block_start', data: { index: 0, content_block: { type: 'text', text: '' } } },
        { type: 'content_block_delta', data: { index: 0, delta: { type: 'text_delta', text: 'Hello' } } },
        { type: 'content_block_delta', data: { index: 0, delta: { type: 'text_delta', text: ' world' } } },
        { type: 'content_block_stop', data: { index: 0 } },
        { type: 'message_delta', data: { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } } },
        { type: 'message_stop', data: {} },
      ]);
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    installFetchMock(app, BASE_URL);

    const result = await callSystem2(prompt, makeConfig(BASE_URL));
    const chunks: System2StreamChunk[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    const textChunks = chunks.filter((c) => c.type === 'text_delta');
    expect(textChunks).toHaveLength(2);
    expect(textChunks[0].text).toBe('Hello');
    expect(textChunks[1].text).toBe(' world');
    expect(result.text).toBe('Hello world');

    const stopChunk = chunks.find((c) => c.type === 'stop');
    expect(stopChunk).toBeDefined();
  });

  it('captures token usage from message events', async () => {
    const BASE_URL = 'http://mock-s2-2.local';
    const app = new Hono();
    app.post('/v1/messages', (c) => {
      const body = sseLines([
        { type: 'message_start', data: { message: { usage: { input_tokens: 42 } } } },
        { type: 'content_block_delta', data: { index: 0, delta: { type: 'text_delta', text: 'ok' } } },
        { type: 'message_delta', data: { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } } },
        { type: 'message_stop', data: {} },
      ]);
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    installFetchMock(app, BASE_URL);

    const result = await callSystem2(prompt, makeConfig(BASE_URL));
    for await (const _ of result.stream) { /* drain */ }

    expect(result.usage.input_tokens).toBe(42);
    expect(result.usage.output_tokens).toBe(7);
  });

  it('retries on first failure then succeeds', async () => {
    const BASE_URL = 'http://mock-s2-3.local';
    let callCount = 0;
    const app = new Hono();
    app.post('/v1/messages', (c) => {
      callCount++;
      if (callCount === 1) {
        return c.text('Internal Server Error', 500);
      }
      const body = sseLines([
        { type: 'message_start', data: { message: { usage: { input_tokens: 1 } } } },
        { type: 'content_block_delta', data: { index: 0, delta: { type: 'text_delta', text: 'retry ok' } } },
        { type: 'message_delta', data: { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } } },
        { type: 'message_stop', data: {} },
      ]);
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    installFetchMock(app, BASE_URL);

    const result = await callSystem2(prompt, makeConfig(BASE_URL));
    for await (const _ of result.stream) { /* drain */ }

    expect(callCount).toBe(2);
    expect(result.text).toBe('retry ok');
  });

  it('degrades to hesitate after all retries fail', async () => {
    const BASE_URL = 'http://mock-s2-4.local';
    const app = new Hono();
    app.post('/v1/messages', (c) => {
      return c.text('Internal Server Error', 500);
    });
    installFetchMock(app, BASE_URL);

    const result = await callSystem2(prompt, makeConfig(BASE_URL));
    const chunks: System2StreamChunk[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    expect(result.text).toBe('...');
    expect(result.degraded).toBe(true);
    expect(result.finishReason).toBe('degraded_http_500');
    expect(chunks[0].type).toBe('text_delta');
    expect(chunks[0].text).toBe('...');
    expect(chunks[1].type).toBe('stop');
  });

  it('handles unreachable server', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    const result = await callSystem2(prompt, makeConfig('http://mock-s2-down.local'));
    const chunks: System2StreamChunk[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    expect(result.text).toBe('...');
    expect(result.degraded).toBe(true);
    expect(result.finishReason).toBe('degraded_network');
    expect(result.usage.output_tokens).toBe(1);
  });

  it('does not retry on abort-like timeout failures', async () => {
    let callCount = 0;
    vi.stubGlobal('fetch', async () => {
      callCount++;
      const err = new Error('This operation was aborted');
      err.name = 'AbortError';
      throw err;
    });

    const result = await callSystem2(prompt, makeConfig('http://mock-s2-timeout.local'));
    const chunks: System2StreamChunk[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    expect(callCount).toBe(1);
    expect(result.text).toBe('...');
    expect(result.degraded).toBe(true);
    expect(result.finishReason).toBe('degraded_timeout');
    expect(chunks[0].type).toBe('text_delta');
  });

  it('uses kaomoji degrade style when configured', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    const result = await callSystem2(
      prompt,
      makeConfig('http://mock-s2-down.local', 'kaomoji'),
    );
    const chunks: System2StreamChunk[] = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }

    expect(kaomojiSet.has(result.text)).toBe(true);
    expect(chunks[0].type).toBe('text_delta');
    expect(chunks[0].text).toBe(result.text);
    expect(chunks[1].type).toBe('stop');
  });
});

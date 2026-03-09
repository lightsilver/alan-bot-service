import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const clawtiQueryOneMock = vi.fn();
vi.mock('../../../storage/pg/clawti-pool.js', () => ({
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { clawtiRoutes } from '../clawti.js';

function createApp(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', clawtiRoutes({ run: runImpl } as any));
  return app;
}

beforeEach(() => {
  process.env.CLAWTI_SERVICE_KEY = 'test-clawti-key';
  clawtiQueryOneMock.mockReset();
  clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
});

afterEach(() => {
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('clawti routes contract', () => {
  it('allows health without auth', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));
    const res = await app.request('http://local/clawti/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-deprecated')).toBe('Use /soulvai2/* instead');
    await expect(res.json()).resolves.toEqual({ status: 'ok', mode: 'clawti-pg' });
  });

  it('returns the documented non-streaming chat contract', async () => {
    const app = createApp(async () => ({
      reply: 'hello',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 2,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
    }));

    const res = await app.request('http://local/clawti/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    const body = await res.json() as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(res.headers.get('x-deprecated')).toBe('Use /soulvai2/* instead');
    expect(body.reply).toBe('hello');
    expect(body.trace_id).toBe('trace-1');
    expect(body.decision).toBe('reply');
    expect(body.merged_messages).toBe(2);
    expect(body.delivery_mode).toBe('single');
    expect(body.segments).toBeTruthy();
    expect(body.metrics).toBeTruthy();
  });

  it('returns Anthropic-style SSE events for streaming chat', async () => {
    const app = createApp(async () => ({
      reply: 'hello world',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello world', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 11 } },
    }));

    const res = await app.request('http://local/clawti/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('event: message_start');
    expect(text).toContain('event: content_block_start');
    expect(text).toContain('event: content_block_delta');
    expect(text).toContain('event: content_block_stop');
    expect(text).toContain('event: message_delta');
    expect(text).toContain('event: message_stop');
    expect(text).toContain('"trace_id":"trace-1"');
    expect(text).toContain('"delivery_mode":"single"');
  });
});

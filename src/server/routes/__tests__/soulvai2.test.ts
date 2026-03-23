import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const clawtiQueryOneMock = vi.fn();
const clawtiQueryMock = vi.fn();
vi.mock('../../../storage/pg/clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { soulvai2Routes } from '../soulvai2.js';

function createApp(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', soulvai2Routes({ run: runImpl } as any));
  return app;
}

beforeEach(() => {
  process.env.CLAWTI_SERVICE_KEY = 'test-clawti-key';
  clawtiQueryMock.mockReset();
  clawtiQueryOneMock.mockReset();
  clawtiQueryMock.mockResolvedValue([]);
  clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
});

afterEach(() => {
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('soulvai2 routes contract', () => {
  it('returns display_segments alongside delivery segments for non-streaming chat', async () => {
    const app = createApp(async () => ({
      reply: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 11 } },
    }));

    const res = await app.request('http://local/soulvai2/chat', {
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
    expect(body.segments).toEqual([
      { content: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”', delay_ms: 0 },
    ]);
    expect(body.display_segments).toEqual([
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
  });

  it('returns display_segments in the final streaming payload', async () => {
    const app = createApp(async () => ({
      reply: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 11 } },
    }));

    const res = await app.request('http://local/soulvai2/chat/stream', {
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
    const stopMatch = text.match(/event: message_stop\ndata: (.+)\n/);
    expect(stopMatch).not.toBeNull();
    const payload = JSON.parse(stopMatch![1]);
    expect(payload.segments).toEqual([
      { content: '她走近一步，*轻轻握住你的手*“别紧张，我在这里。”', delay_ms: 0 },
    ]);
    expect(payload.display_segments).toEqual([
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
  });
});

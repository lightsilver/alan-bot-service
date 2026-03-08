import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { soulvaiRoutes } from '../soulvai.js';

function createApp(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', soulvaiRoutes({ run: runImpl } as any));
  return app;
}

beforeEach(() => {
  process.env.SOULVAI_SERVICE_KEY = 'test-soulvai-key';
});

afterEach(() => {
  delete process.env.SOULVAI_SERVICE_KEY;
});

describe('soulvai routes contract', () => {
  it('requires auth for health and chat routes', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate', emotion: {}, impulse: {} }));
    const healthRes = await app.request('http://local/soulvai/health');
    expect(healthRes.status).toBe(401);
    const chatRes = await app.request('http://local/soulvai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });
    expect(chatRes.status).toBe(401);
  });

  it('returns the documented non-streaming chat contract', async () => {
    const app = createApp(async () => ({
      reply: 'hello',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
    }));

    const res = await app.request('http://local/soulvai/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-soulvai-key',
      },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.reply).toBe('hello');
    expect(body.decision).toBe('reply');
    expect(body.emotion).toBeTruthy();
    expect(body.impulse).toBeTruthy();
  });

  it('returns the documented stream token+done SSE contract', async () => {
    const app = createApp(async () => ({
      reply: 'hello',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
    }));

    const res = await app.request('http://local/soulvai/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-soulvai-key',
      },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"type":"token"');
    expect(text).toContain('"content":"hello"');
    expect(text).toContain('"type":"done"');
    expect(text).toContain('"decision":"reply"');
  });
});

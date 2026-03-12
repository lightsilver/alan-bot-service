import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { soulvaiRoutes } from '../soulvai.js';

function createApp(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', soulvaiRoutes({ run: runImpl } as any));
  return app;
}

beforeEach(() => {
  process.env.SOULVAI_SERVICE_KEY = 'test-soulvai-key';
  process.env.SOULVAI_MERGE_WINDOW_MS = '0';
  delete process.env.ALAN_SERVICE_KEY;
  delete process.env.CLAWTI_SERVICE_KEY;
});

afterEach(() => {
  delete process.env.SOULVAI_SERVICE_KEY;
  delete process.env.SOULVAI_MERGE_WINDOW_MS;
  delete process.env.ALAN_SERVICE_KEY;
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('soulvai routes contract', () => {
  it('allows health without auth and still protects chat routes', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate', emotion: {}, impulse: {} }));
    const healthRes = await app.request('http://local/soulvai/health');
    expect(healthRes.status).toBe(200);
    await expect(healthRes.json()).resolves.toEqual({ status: 'ok', mode: 'soulvai-pg' });
    const chatRes = await app.request('http://local/soulvai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });
    expect(chatRes.status).toBe(401);
  });

  it('falls back to ALAN_SERVICE_KEY when SOULVAI_SERVICE_KEY is unset', async () => {
    delete process.env.SOULVAI_SERVICE_KEY;
    process.env.ALAN_SERVICE_KEY = 'shared-key';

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
        'x-service-key': 'shared-key',
      },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });

    expect(res.status).toBe(200);
  });

  it('falls back to CLAWTI_SERVICE_KEY when SOULVAI_SERVICE_KEY and ALAN_SERVICE_KEY are unset', async () => {
    delete process.env.SOULVAI_SERVICE_KEY;
    delete process.env.ALAN_SERVICE_KEY;
    process.env.CLAWTI_SERVICE_KEY = 'shared-clawti-key';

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
        'x-service-key': 'shared-clawti-key',
      },
      body: JSON.stringify({ workspace_key: 'ws-1', message: 'hi' }),
    });

    expect(res.status).toBe(200);
  });

  it('rejects unsafe workspace keys before touching the engine', async () => {
    const runSpy = vi.fn();
    const app = createApp(runSpy);

    const res = await app.request('http://local/soulvai/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-soulvai-key',
      },
      body: JSON.stringify({ workspace_key: '../escape', message: 'hi' }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'workspace_key contains unsafe characters',
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it('returns the documented non-streaming chat contract', async () => {
    const app = createApp(async () => ({
      reply: 'hello',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['runtime_state_unavailable', 'planner_contract_unavailable'],
      },
      merged_messages: 2,
      segments: [{ content: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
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
    expect(body.trace_id).toBe('trace-1');
    expect(body.decision).toBe('reply');
    expect(body.emotion).toBeTruthy();
    expect(body.impulse).toBeTruthy();
    expect(body.kernel_entry).toBeTruthy();
    expect((body.kernel_entry as Record<string, unknown>).entry_mode).toBe('reject');
    expect(body.merged_messages).toBe(2);
    expect(body.segments).toBeTruthy();
    expect(body.delivery_mode).toBe('single');
    expect(body.metrics).toBeTruthy();
  });

  it('returns Anthropic-style SSE events for streaming chat', async () => {
    const app = createApp(async (_workspaceKey, _event, hooks: any) => {
      await hooks?.onSystem2Chunk?.({ type: 'text_delta', text: 'hello ' } as any);
      await hooks?.onSystem2Chunk?.({ type: 'text_delta', text: 'world' } as any);
      return {
      reply: 'hello',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['runtime_state_unavailable', 'planner_contract_unavailable'],
      },
      merged_messages: 1,
      segments: [{ content: 'hello world', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 11 } },
      };
    });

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
    expect(text).toContain('event: message_start');
    expect(text).toContain('event: content_block_start');
    expect(text).toContain('event: content_block_delta');
    expect(text).toContain('event: content_block_stop');
    expect(text).toContain('event: message_delta');
    expect(text).toContain('event: message_stop');
    expect(text).toContain('"text":"hello "');
    expect(text).toContain('"text":"world"');
    expect(text).toContain('"trace_id":"trace-1"');
    expect(text).toContain('"delivery_mode":"single"');
    expect(text).toContain('"kernel_entry"');
    expect(text).toContain('"entry_mode":"reject"');
  });
});

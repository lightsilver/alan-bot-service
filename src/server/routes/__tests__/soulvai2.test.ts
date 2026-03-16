import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();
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

function getRunContext(
  runImpl: ReturnType<typeof vi.fn>,
  index: number,
): unknown {
  const call = runImpl.mock.calls[index] as unknown[] | undefined;
  return call?.[2];
}

function getRunEvent(
  runImpl: ReturnType<typeof vi.fn>,
  index: number,
): unknown {
  const call = runImpl.mock.calls[index] as unknown[] | undefined;
  return call?.[1];
}

beforeEach(() => {
  process.env.CLAWTI_SERVICE_KEY = 'test-clawti-key';
  clawtiQueryMock.mockReset();
  clawtiQueryOneMock.mockReset();
  clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
  clawtiQueryMock.mockResolvedValue([]);
});

afterEach(() => {
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('soulvai2 routes contract', () => {
  it('allows health without auth', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));
    const res = await app.request('http://local/soulvai2/health');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: 'ok', mode: 'soulvai2-pg' });
  });

  it('returns the clawti-compatible non-streaming chat contract', async () => {
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
        accepted: true,
        entry_mode: 'limited',
        reject_reasons: [],
        capabilities: {
          state_update_allowed: true,
          planner_allowed: true,
          s2_execution_allowed: true,
          public_life_side_effects_allowed: false,
          tool_side_effects_allowed: false,
          media_side_effects_allowed: false,
        },
        limited_reply_enforcement: 'safe_fallback',
        limited_reply_validation_errors: ['SEMANTIC_RISK_BLOCKED'],
      },
      merged_messages: 2,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      public_life_bridge: {
        public_life: { created_offer: true },
      },
      metrics: { token_usage: { s2_out: 7 } },
    }));
    const app = createApp(runImpl);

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
        domain_profile: 'creator_adult',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.reply).toBe('hello');
    expect(body.trace_id).toBe('trace-1');
    expect(body.decision).toBe('reply');
    expect(body.merged_messages).toBe(2);
    expect(body.delivery_mode).toBe('single');
    expect(body.effective_domain_profile).toBe('creator_adult');
    expect(body.segments).toBeTruthy();
    expect(body.kernel_entry).toBeTruthy();
    expect(body.public_life_bridge).toEqual({
      public_life: { created_offer: true },
    });
    expect(body.side_effects).toEqual({
      public_life_bridge_allowed: false,
      public_life_bridge_executed: true,
    });
    expect((body.kernel_entry as Record<string, unknown>).entry_mode).toBe('limited');
    expect(body.metrics).toBeTruthy();
    expect(runImpl).toHaveBeenCalledTimes(1);
    expect(getRunContext(runImpl, 0)).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'creator_adult',
    });
  });

  it('returns Anthropic-style SSE events for streaming chat', async () => {
    const runImpl = vi.fn(async (_workspaceKey, _event, _context, hooks: any) => {
      await hooks?.onSystem2Chunk?.({ type: 'reasoning_delta', text: 'thinking' } as any);
      await hooks?.onSystem2Chunk?.({ type: 'text_delta', text: 'hello ' } as any);
      await hooks?.onSystem2Chunk?.({ type: 'text_delta', text: 'world' } as any);
      return {
      reply: 'hello world',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
        accepted: true,
        entry_mode: 'limited',
        reject_reasons: [],
        capabilities: {
          state_update_allowed: true,
          planner_allowed: true,
          s2_execution_allowed: true,
          public_life_side_effects_allowed: false,
          tool_side_effects_allowed: false,
          media_side_effects_allowed: false,
        },
      },
      merged_messages: 1,
      segments: [{ text: 'hello world', delay_ms: 0 }],
      delivery_mode: 'single',
      public_life_bridge: {
        public_life: { created_offer: true },
      },
      metrics: { token_usage: { s2_out: 11 } },
      };
    });
    const app = createApp(runImpl);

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
        domain_profile: 'creator_adult',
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
    expect(text).toContain('"text":"hello "');
    expect(text).toContain('"text":"world"');
    expect(text).not.toContain('"text":{"type":"text_delta"');
    expect(text).toContain('"trace_id":"trace-1"');
    expect(text).toContain('"delivery_mode":"single"');
    expect(text).toContain('"effective_domain_profile":"creator_adult"');
    expect(text).toContain('"kernel_entry"');
    expect(text).toContain('"entry_mode":"limited"');
    expect(text).toContain('"public_life_bridge"');
    expect(text).toContain('"public_life_bridge_allowed":false');
    expect(runImpl).toHaveBeenCalledTimes(1);
    expect(getRunContext(runImpl, 0)).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'creator_adult',
    });
  });

  it('preserves caller metadata while merging response_locale into the engine event', async () => {
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-meta',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 5 } },
    }));
    const app = createApp(runImpl);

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
        response_locale: 'zh',
        metadata: {
          user_name: 'Jacob',
          source_surface: 'chat',
        },
      }),
    });

    expect(res.status).toBe(200);
    expect(getRunEvent(runImpl, 0)).toMatchObject({
      metadata: {
        response_locale: 'zh',
        user_name: 'Jacob',
        source_surface: 'chat',
      },
    });
  });

  it('preserves locale policy metadata alongside response_locale', async () => {
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-locale-policy',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 5 } },
    }));
    const app = createApp(runImpl);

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
        response_locale: 'en',
        locale_policy: 'follow_user_locale',
        explicit_language_override: 'en',
        metadata: {
          source_surface: 'chat',
        },
      }),
    });

    expect(res.status).toBe(200);
    expect(getRunEvent(runImpl, 0)).toMatchObject({
      metadata: {
        response_locale: 'en',
        response_locale_policy: 'follow_user_locale',
        explicit_language_override: 'en',
        source_surface: 'chat',
      },
    });
  });

  it('rejects invalid domain_profile values', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));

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
        domain_profile: 'unknown_domain',
      }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'domain_profile must be one of companion_safe, therapeutic_support, creator_adult',
    });
  });

  it('accepts Authorization Basic auth in addition to x-service-key', async () => {
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-basic',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
    }));
    const app = createApp(runImpl);
    const basic = Buffer.from('demo:test-clawti-key').toString('base64');

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${basic}`,
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    expect(runImpl).toHaveBeenCalledTimes(1);
  });

  it('returns 400 for malformed JSON on non-streaming chat', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: '{"message":',
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'Malformed JSON body',
    });
  });

  it('returns 400 for malformed JSON on streaming chat', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));

    const res = await app.request('http://local/soulvai2/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: '{"message":',
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'Malformed JSON body',
    });
  });

  it('keeps separate inbox execution paths for different domain profiles', async () => {
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
    }));
    const app = createApp(runImpl);

    const send = (domainProfile: string) => app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: `hi ${domainProfile}`,
        user_id: 'user-a',
        character_id: 'char-a',
        domain_profile: domainProfile,
      }),
    });

    const first = await send('companion_safe');
    const second = await send('creator_adult');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(runImpl).toHaveBeenCalledTimes(2);
    expect(getRunContext(runImpl, 0)).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'companion_safe',
    });
    expect(getRunContext(runImpl, 1)).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'creator_adult',
    });
  });

  it('derives domain_profile from PG-backed workspace metadata when the request omits it', async () => {
    clawtiQueryOneMock
      .mockResolvedValueOnce({ workspace_key: 'ws-derived' })
      .mockResolvedValueOnce({
        agent_id: 'agent-derived',
        identity: '# Identity',
        soul: '# Soul',
        preset: null,
        agent_metadata: { domain_profile: 'creator_adult' },
        card_data: null,
      });
    const runImpl = vi.fn(async () => ({
      reply: 'hello',
      trace_id: 'trace-derived-domain',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ text: 'hello', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
    }));
    const app = createApp(runImpl);

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        message: 'hi',
        user_id: 'user-derived',
        character_id: 'char-derived',
      }),
    });

    expect(res.status).toBe(200);
    expect(runImpl).toHaveBeenCalledTimes(1);
    await expect(res.json()).resolves.toMatchObject({
      effective_domain_profile: 'creator_adult',
    });
    expect(getRunContext(runImpl, 0)).toEqual({
      userId: 'user-derived',
      characterId: 'char-derived',
      domainProfile: 'creator_adult',
    });
  });
});

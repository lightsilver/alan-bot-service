/**
 * Domain profile parity smoke tests.
 *
 * Verifies that both /soulvai2/chat and /api/v1/chat/messages accept,
 * propagate, and fall back on domain_profile consistently.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const clawtiQueryOneMock = vi.fn();
const clawtiQueryMock = vi.fn();
vi.mock('../storage/pg/clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { soulvai2Routes } from '../server/routes/soulvai2.js';
import { apiV1Routes } from '../server/routes/api-v1.js';

const DEFAULT_RUN_RESULT = {
  reply: 'ok',
  trace_id: 'trace-1',
  decision: 'reply' as const,
  emotion: { current: { joy: 0.5 } },
  impulse: { value: 0.5 },
  merged_messages: 1,
  segments: [{ content: 'ok', delay_ms: 0 }],
  delivery_mode: 'single' as const,
  metrics: { token_usage: { s2_out: 5 } },
};

function makeRunSpy() {
  const calls: Array<{ workspaceKey: string; domainProfile: string }> = [];
  const impl = async (workspaceKey: string, _event: unknown, opts: any) => {
    calls.push({ workspaceKey, domainProfile: opts.domainProfile });
    return { ...DEFAULT_RUN_RESULT };
  };
  return { calls, impl };
}

function createSoulvai2App(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', soulvai2Routes({ run: runImpl } as any));
  return app;
}

function createApiV1AppWithClawti(clawtiRunImpl: (...args: unknown[]) => Promise<unknown>) {
  const stubEngine = {
    config: { workspace_path: '/tmp/test-ws', debug_mode: false },
    inbox: { submit: vi.fn() },
    destroy: vi.fn(),
  } as any;
  const clawtiEngine = { run: clawtiRunImpl } as any;
  const app = new Hono();
  app.route('/', apiV1Routes(stubEngine, undefined, { clawti: clawtiEngine }));
  return app;
}

beforeEach(() => {
  process.env.CLAWTI_SERVICE_KEY = 'test-key';
  clawtiQueryMock.mockReset();
  clawtiQueryOneMock.mockReset();
  clawtiQueryMock.mockResolvedValue([]);
  clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
});

afterEach(() => {
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('domain profile parity: soulvai2 and api-v1', () => {
  it('soulvai2/chat propagates explicit domain_profile to engine.run()', async () => {
    const spy = makeRunSpy();
    const app = createSoulvai2App(spy.impl);

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-service-key': 'test-key' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hello',
        user_id: 'user-a',
        character_id: 'char-a',
        domain_profile: 'creator_adult',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.effective_domain_profile).toBe('creator_adult');
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]!.domainProfile).toBe('creator_adult');
  });

  it('soulvai2/chat falls back to companion_safe when domain_profile is omitted', async () => {
    const spy = makeRunSpy();
    const app = createSoulvai2App(spy.impl);

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-service-key': 'test-key' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hello',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.effective_domain_profile).toBe('companion_safe');
    expect(spy.calls[0]!.domainProfile).toBe('companion_safe');
  });

  it('api-v1/chat/messages propagates explicit domain_profile to clawti engine.run()', async () => {
    const spy = makeRunSpy();
    const app = createApiV1AppWithClawti(spy.impl);

    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hello',
        user_id: 'user-a',
        character_id: 'char-a',
        domain_profile: 'creator_adult',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; data: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]!.domainProfile).toBe('creator_adult');
  });

  it('api-v1/chat/messages falls back to companion_safe when domain_profile is omitted', async () => {
    const spy = makeRunSpy();
    const app = createApiV1AppWithClawti(spy.impl);

    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hello',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; data: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]!.domainProfile).toBe('companion_safe');
  });

  it('rejects invalid domain_profile on soulvai2/chat with 400', async () => {
    const spy = makeRunSpy();
    const app = createSoulvai2App(spy.impl);

    const res = await app.request('http://local/soulvai2/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-service-key': 'test-key' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hello',
        user_id: 'user-a',
        character_id: 'char-a',
        domain_profile: 'not_a_real_profile',
      }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as Record<string, unknown>;
    expect(body.error).toContain('domain_profile');
    expect(spy.calls).toHaveLength(0);
  });
});

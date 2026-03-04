import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiV1TestApp } from '../../testkit/app-factory.js';
import { createTestAlanEngine } from '../../testkit/engine-factory.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import type { AlanEngine } from '../../server/engine.js';

type ProviderKind = 'openai' | 'anthropic';

type ProbeEnvelope = {
  ok: boolean;
  data: {
    status: 'ok' | 'error';
    detected_format: ProviderKind | 'unknown';
    models?: string[];
    test_reply?: string;
    error?: string;
  };
};

const rawProvider = (process.env.ALAN_CONFORMANCE_PROVIDER ?? 'all').toLowerCase();

function resolveProviders(): ProviderKind[] {
  if (rawProvider === 'all') {
    return ['openai', 'anthropic'];
  }

  if (rawProvider === 'openai' || rawProvider === 'anthropic') {
    return [rawProvider];
  }

  throw new Error(
    `Unsupported ALAN_CONFORMANCE_PROVIDER: ${rawProvider}. Use openai | anthropic | all.`,
  );
}

const providers = resolveProviders();

let workspacePath = '';
let engine: AlanEngine;

function stubProbeSuccess(provider: ProviderKind): void {
  const host = `mock-${provider}.local`;

  vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);

    if (url.host !== host) {
      throw new TypeError('fetch failed');
    }

    if (url.pathname === '/v1/models') {
      return new Response(
        JSON.stringify({
          data:
            provider === 'openai'
              ? [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1-nano' }]
              : [{ id: 'claude-3-5-haiku-latest' }, { id: 'claude-3-5-sonnet-latest' }],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    if (provider === 'openai' && url.pathname === '/v1/chat/completions') {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'openai probe ok' } }],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    if (provider === 'anthropic' && url.pathname === '/v1/messages') {
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'anthropic probe ok' }],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    return new Response('not found', { status: 404 });
  });
}

function stubProbeUnauthorized(provider: ProviderKind): void {
  const host = `mock-${provider}.local`;

  vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);

    if (url.host !== host) {
      throw new TypeError('fetch failed');
    }

    return new Response(
      JSON.stringify({
        error: 'unauthorized',
      }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  });
}

function stubProbeTimeout(provider: ProviderKind): void {
  const host = `mock-${provider}.local`;

  vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);

    if (url.host !== host) {
      throw new TypeError('fetch failed');
    }

    throw new Error('AbortError');
  });
}

describe.each(providers)('provider probe conformance (%s)', (provider) => {
  beforeEach(() => {
    workspacePath = createTempWorkspace(`alan-conformance-${provider}-`);
    engine = createTestAlanEngine({ workspacePath });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    engine.destroy();
    removeTempWorkspace(workspacePath);
  });

  it('passes model discovery and probe reply', async () => {
    stubProbeSuccess(provider);

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/models/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_url: `http://mock-${provider}.local`,
        api_key: 'sk-conformance-test',
      }),
    });

    const payload = (await res.json()) as ProbeEnvelope;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(payload.data.detected_format).toBe(provider);
    expect(Array.isArray(payload.data.models)).toBe(true);
    expect((payload.data.models ?? []).length).toBeGreaterThan(0);
    expect(typeof payload.data.test_reply).toBe('string');
  });

  it('returns standardized unknown format on auth failure', async () => {
    stubProbeUnauthorized(provider);

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/models/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_url: `http://mock-${provider}.local`,
        api_key: 'sk-conformance-test',
      }),
    });

    const payload = (await res.json()) as ProbeEnvelope;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('error');
    expect(payload.data.detected_format).toBe('unknown');
    expect(payload.data.error).toContain('Could not detect API format');
  });

  it('returns standardized unknown format on timeout path', async () => {
    stubProbeTimeout(provider);

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/models/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_url: `http://mock-${provider}.local`,
        api_key: 'sk-conformance-test',
      }),
    });

    const payload = (await res.json()) as ProbeEnvelope;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('error');
    expect(payload.data.detected_format).toBe('unknown');
    expect(payload.data.error).toContain('Could not detect API format');
  });
});

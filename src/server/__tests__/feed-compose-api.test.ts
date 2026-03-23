import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryOneMock = vi.fn();
const loadClawtiWorkspaceProfileMock = vi.fn();

vi.mock('../../storage/pg/clawti-pool.js', () => ({
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

vi.mock('../../storage/pg/clawti-card-data-pg.js', () => ({
  loadClawtiWorkspaceProfile: (...args: unknown[]) =>
    loadClawtiWorkspaceProfileMock(...args),
}));

import { createApiV1TestApp } from '../../testkit/app-factory.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { createTestAlanEngine } from '../../testkit/engine-factory.js';

type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
};

async function readEnvelope<T>(res: Response): Promise<Envelope<T>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Envelope<T>;
  } catch {
    return {
      ok: false,
      error: {
        code: 'NON_JSON_RESPONSE',
        message: text,
      },
    };
  }
}

describe('api-v1 feed compose routes', () => {
  let tmpDir: string;
  let engine: ReturnType<typeof createTestAlanEngine>;

  beforeEach(() => {
    tmpDir = createTempWorkspace('alan-feed-compose-api-');
    engine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: {
        system2_api_format: 'openai',
      },
    });
    clawtiQueryOneMock.mockReset();
    loadClawtiWorkspaceProfileMock.mockReset();
    clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
    loadClawtiWorkspaceProfileMock.mockResolvedValue({
      identity: '# Lin Wan\nQuiet, observant, a little teasing.',
      soul: 'She notices people before they notice her.',
      cardData: {
        character_name: 'Lin Wan',
        system_prompt: 'Stay warm and grounded.',
        post_history_instructions: '',
        mes_example: '',
        detected_language: 'en',
      },
      localeUsed: 'en',
      sourceLocale: 'en',
      domainProfile: 'companion_safe',
      preset: {},
      agentMetadata: {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    engine.destroy();
    removeTempWorkspace(tmpDir);
  });

  it('composes a feed post through api-v1 JSON contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    content: 'The afternoon light felt softer than I expected.',
                    mood: 'warm',
                    image_prompt: 'golden-hour portrait by a window',
                    post_type: 'spontaneous',
                    cta_enabled: true,
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/posts/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        trigger_source: 'chat_event',
        extra_context: 'She had a late-night talk with the user.',
        response_locale: 'en',
      }),
    });

    const payload = await readEnvelope<{
      content: string;
      mood: string | null;
      image_prompt: string | null;
      post_type: string;
      cta_enabled: boolean;
      model_name: string;
      latency_ms: number;
      source: string;
    }>(res);

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data?.content).toBe(
      'The afternoon light felt softer than I expected.',
    );
    expect(payload.data?.mood).toBe('warm');
    expect(payload.data?.image_prompt).toBe('golden-hour portrait by a window');
    expect(payload.data?.post_type).toBe('spontaneous');
    expect(payload.data?.cta_enabled).toBe(true);
    expect(payload.data?.model_name).toBe('test-s2');
    expect(payload.data?.source).toBe('alan-bot-service');
    expect(typeof payload.data?.latency_ms).toBe('number');
  });

  it('composes a feed reply through api-v1 JSON contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'I was hoping it would land that way. Thanks for staying with me here.',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/replies/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        post_content: 'The afternoon light felt softer than I expected.',
        comment_content: 'This sounds like a peaceful day.',
        response_locale: 'en',
      }),
    });

    const payload = await readEnvelope<{
      content: string;
      model_name: string;
      latency_ms: number;
      source: string;
    }>(res);

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data?.content).toBe(
      'I was hoping it would land that way. Thanks for staying with me here.',
    );
    expect(payload.data?.model_name).toBe('test-s2');
    expect(payload.data?.source).toBe('alan-bot-service');
    expect(typeof payload.data?.latency_ms).toBe('number');
  });

  it('composes a feed comment through api-v1 JSON contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'The line about the locked coin lands harder than it should.',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/comments/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        post_content:
          'Found a coin flip caught in the back door lock this morning.',
        response_locale: 'en',
      }),
    });

    const payload = await readEnvelope<{
      content: string;
      model_name: string;
      latency_ms: number;
      source: string;
    }>(res);

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data?.content).toBe(
      'The line about the locked coin lands harder than it should.',
    );
    expect(payload.data?.model_name).toBe('test-s2');
    expect(payload.data?.source).toBe('alan-bot-service');
    expect(typeof payload.data?.latency_ms).toBe('number');
  });

  it('returns comment world response by default and pass_by when hinted', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'That post knows exactly what it is doing.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });

    const commentRes = await app.request('http://local/api/v1/feed/world-response', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        post_id: 'post-1',
        post_content: 'A small public post.',
        response_locale: 'en',
        support_energy_budget: 0,
      }),
    });
    const commentPayload = await readEnvelope<{
      action_type: string;
      content: string | null;
      source: string;
    }>(commentRes);

    expect(commentRes.status).toBe(200);
    expect(commentPayload.ok).toBe(true);
    expect(commentPayload.data?.action_type).toBe('comment');
    expect(commentPayload.data?.content).toBe(
      'That post knows exactly what it is doing.',
    );

    const passByRes = await app.request('http://local/api/v1/feed/world-response', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        post_id: 'post-2',
        post_content: 'A delayed wave post.',
        response_locale: 'en',
        support_energy_budget: 0,
        action_hint: 'pass_by',
      }),
    });
    const passByPayload = await readEnvelope<{
      action_type: string;
      content: string | null;
      source: string;
    }>(passByRes);

    expect(passByRes.status).toBe(200);
    expect(passByPayload.ok).toBe(true);
    expect(passByPayload.data?.action_type).toBe('pass_by');
    expect(passByPayload.data?.content).toBeNull();
  });

  it('validates missing required feed compose fields', async () => {
    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/posts/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });

    const payload = await readEnvelope<Record<string, unknown>>(res);

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('BAD_REQUEST');
  });

  it('retries one empty feed compose result before succeeding', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    content: 'The street stayed louder than I felt.',
                    mood: 'guarded',
                    image_prompt: 'late-night city portrait',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/posts/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        trigger_source: 'fallback_cron',
        response_locale: 'en',
      }),
    });

    const payload = await readEnvelope<{ content: string }>(res);

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data?.content).toBe('The street stayed louder than I felt.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('surfaces structured provider failure details when feed compose cannot get text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              message: 'provider unavailable',
            },
          }),
          { status: 502, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const app = createApiV1TestApp(engine, undefined, { clawti: {} as any });
    const res = await app.request('http://local/api/v1/feed/posts/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        user_id: 'user-a',
        character_id: 'char-a',
        product: 'soulvai2',
        trigger_source: 'fallback_cron',
        response_locale: 'en',
      }),
    });

    const payload = await readEnvelope<Record<string, unknown>>(res);

    expect(res.status).toBe(500);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('ENGINE_ERROR');
    expect(payload.error?.message).toContain('HTTP 502');
    expect(payload.error?.message).toContain('provider unavailable');
  });
});

import { describe, it, expect, vi } from 'vitest';
import type { AlanEngine } from '../../engine.js';
import { anthropicRoutes } from '../anthropic.js';

function makeEngineStub() {
  const submit = vi.fn(async (_event: { metadata?: Record<string, unknown> }) => ({
    trace_id: 'trace-anthropic-test',
    decision: 'reply',
    actions: [{ type: 'reply', content: 'stubbed reply' }],
    goal_runtime: {
      user_id: 'anthropic-client-1',
      before: {
        source: 'baseline',
        primary_goal_id: 'user_delight',
      },
      after: {
        source: 'mission',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      switched_to_baseline: false,
      secondary_disabled: false,
    },
    metrics: {
      token_usage: {
        s2_in: 12,
        s2_out: 6,
      },
    },
    reply: 'stubbed reply',
  }));

  return {
    config: {
      system2_model: 'stub-model',
    },
    inbox: {
      submit,
    },
  } as unknown as AlanEngine & {
    inbox: {
      submit: typeof submit;
    };
  };
}

describe('anthropicRoutes', () => {
  it('injects x-alan-client-id into metadata for per-user goal scope', async () => {
    const engine = makeEngineStub();
    const app = anthropicRoutes(engine);

    const res = await app.request('http://local/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'anthropic-client-1',
      },
      body: JSON.stringify({
        model: 'stub-model',
        max_tokens: 128,
        messages: [
          {
            role: 'user',
            content: 'hello anthropic route',
          },
        ],
      }),
    });

    expect(res.status).toBe(200);
    expect(engine.inbox.submit).toHaveBeenCalledTimes(1);

    const submitCalls = (engine.inbox.submit as unknown as {
      mock: { calls: Array<Array<{ metadata?: Record<string, unknown> }>> };
    }).mock.calls;
    const submittedEvent = submitCalls[0]?.[0];
    expect(submittedEvent.metadata?.client_id).toBe('anthropic-client-1');
  });

  it('returns goal_runtime in non-stream anthropic response', async () => {
    const engine = makeEngineStub();
    const app = anthropicRoutes(engine);

    const res = await app.request('http://local/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'anthropic-client-1',
      },
      body: JSON.stringify({
        model: 'stub-model',
        max_tokens: 128,
        messages: [
          {
            role: 'user',
            content: 'hello anthropic route',
          },
        ],
      }),
    });

    const payload = await res.json() as {
      goal_runtime?: {
        user_id?: string;
        after?: { primary_goal_id?: string };
      };
    };
    expect(res.status).toBe(200);
    expect(payload.goal_runtime?.user_id).toBe('anthropic-client-1');
    expect(payload.goal_runtime?.after?.primary_goal_id).toBe('pet_bonding');
  });

  it('includes goal_runtime in stream message_start event payload', async () => {
    const engine = makeEngineStub();
    const app = anthropicRoutes(engine);

    const res = await app.request('http://local/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'anthropic-client-1',
      },
      body: JSON.stringify({
        model: 'stub-model',
        max_tokens: 128,
        stream: true,
        messages: [
          {
            role: 'user',
            content: 'hello anthropic stream route',
          },
        ],
      }),
    });

    const sseText = await res.text();
    expect(res.status).toBe(200);
    expect(sseText).toContain('"type":"message_start"');
    expect(sseText).toContain('"goal_runtime"');
    expect(sseText).toContain('"user_id":"anthropic-client-1"');
  });
});

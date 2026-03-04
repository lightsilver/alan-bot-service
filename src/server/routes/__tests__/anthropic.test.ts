import { describe, it, expect, vi } from 'vitest';
import type { AlanEngine } from '../../engine.js';
import { anthropicRoutes } from '../anthropic.js';

function makeEngineStub() {
  const submit = vi.fn(async () => ({
    trace_id: 'trace-anthropic-test',
    decision: 'reply',
    actions: [{ type: 'reply', content: 'stubbed reply' }],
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

    const submittedEvent = engine.inbox.submit.mock.calls[0]?.[0] as {
      metadata?: Record<string, unknown>;
    };
    expect(submittedEvent.metadata?.client_id).toBe('anthropic-client-1');
  });
});

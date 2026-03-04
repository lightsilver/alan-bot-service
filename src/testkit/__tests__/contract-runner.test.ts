import { describe, expect, it, vi } from 'vitest';
import { createJsonContractRuns } from '../contract-runner.js';

describe('createJsonContractRuns', () => {
  it('executes request/assert with parsed JSON payload', async () => {
    const runList = createJsonContractRuns(
      () => ({ base: 'http://local' }),
      [
        {
          name: 'health contract',
          request: async (ctx) => {
            expect(ctx.base).toBe('http://local');
            return new Response(JSON.stringify({ ok: true, data: { status: 'ok' } }));
          },
          assert: ({ response, payload }) => {
            expect(response.status).toBe(200);
            expect(payload).toEqual({ ok: true, data: { status: 'ok' } });
          },
        },
      ],
    );

    expect(runList).toHaveLength(1);
    await runList[0].run();
  });

  it('calls contextFactory once per contract case run', async () => {
    const contextFactory = vi.fn(() => ({ token: Date.now() }));

    const runs = createJsonContractRuns(contextFactory, [
      {
        name: 'case A',
        request: async () => new Response(JSON.stringify({ ok: true })),
        assert: () => {},
      },
      {
        name: 'case B',
        request: async () => new Response(JSON.stringify({ ok: true })),
        assert: () => {},
      },
    ]);

    await runs[0].run();
    await runs[1].run();
    expect(contextFactory).toHaveBeenCalledTimes(2);
  });
});


import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createJsonContractRuns } from '../../testkit/contract-runner.js';

type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
};

function makeVirtualContractApp(): Hono {
  const app = new Hono();

  // Virtual route sample for fast contract onboarding.
  app.get('/api/v1/virtual/ping', (c) =>
    c.json({
      ok: true,
      data: {
        status: 'ok',
        source: 'virtual-contract-sample',
      },
    }));

  app.post('/api/v1/virtual/ping', async (c) => {
    const body = await c.req.json<{ message?: string }>().catch(() => null);
    if (!body?.message) {
      return c.json(
        {
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'message is required',
          },
        },
        400,
      );
    }

    return c.json({
      ok: true,
      data: {
        echoed: body.message,
      },
    });
  });

  return app;
}

describe('virtual route contract sample', () => {
  for (const testCase of createJsonContractRuns(
    () => ({ app: makeVirtualContractApp() }),
    [
      {
        name: 'GET /api/v1/virtual/ping returns stable envelope',
        request: async ({ app }) => await app.request('http://local/api/v1/virtual/ping'),
        assert: ({ response, payload }) => {
          const body = payload as Envelope<{ status: string; source: string }>;
          expect(response.status).toBe(200);
          expect(body.ok).toBe(true);
          expect(body.data?.status).toBe('ok');
          expect(body.data?.source).toBe('virtual-contract-sample');
        },
      },
      {
        name: 'POST /api/v1/virtual/ping validates request payload',
        request: async ({ app }) =>
          await app.request('http://local/api/v1/virtual/ping', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        assert: ({ response, payload }) => {
          const body = payload as Envelope<Record<string, unknown>>;
          expect(response.status).toBe(400);
          expect(body.ok).toBe(false);
          expect(body.error?.code).toBe('BAD_REQUEST');
        },
      },
      {
        name: 'POST /api/v1/virtual/ping echoes message on success',
        request: async ({ app }) =>
          await app.request('http://local/api/v1/virtual/ping', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'hello contract' }),
          }),
        assert: ({ response, payload }) => {
          const body = payload as Envelope<{ echoed: string }>;
          expect(response.status).toBe(200);
          expect(body.ok).toBe(true);
          expect(body.data?.echoed).toBe('hello contract');
        },
      },
    ],
  )) {
    it(testCase.name, testCase.run);
  }
});

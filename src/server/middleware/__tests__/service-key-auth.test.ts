import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { serviceKeyAuth } from '../service-key-auth.js';

function createApp() {
  const app = new Hono();
  app.use('/api/v1/*', serviceKeyAuth({ allowPaths: ['/api/v1/health'] }));
  app.get('/api/v1/health', (c) => c.json({ ok: true }));
  app.get('/api/v1/config', (c) => c.json({ ok: true }));
  return app;
}

beforeEach(() => {
  process.env.ALAN_SERVICE_KEY = 'shared-key';
  delete process.env.CLAWTI_SERVICE_KEY;
});

afterEach(() => {
  delete process.env.ALAN_SERVICE_KEY;
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('serviceKeyAuth', () => {
  it('allows configured health paths without auth', async () => {
    const app = createApp();
    const res = await app.request('http://local/api/v1/health');
    expect(res.status).toBe(200);
  });

  it('rejects protected routes without a key', async () => {
    const app = createApp();
    const res = await app.request('http://local/api/v1/config');
    expect(res.status).toBe(401);
  });

  it('allows protected routes with a matching key', async () => {
    const app = createApp();
    const res = await app.request('http://local/api/v1/config', {
      headers: { 'x-service-key': 'shared-key' },
    });
    expect(res.status).toBe(200);
  });

  it('accepts bearer auth as an alternative to x-service-key', async () => {
    const app = createApp();
    const res = await app.request('http://local/api/v1/config', {
      headers: { Authorization: 'Bearer shared-key' },
    });
    expect(res.status).toBe(200);
  });

  it('accepts basic auth with the service key as the password', async () => {
    const app = createApp();
    const encoded = Buffer.from('alan:shared-key').toString('base64');
    const res = await app.request('http://local/api/v1/config', {
      headers: { Authorization: `Basic ${encoded}` },
    });
    expect(res.status).toBe(200);
  });

  it('falls back to product service keys when ALAN_SERVICE_KEY is absent', async () => {
    delete process.env.ALAN_SERVICE_KEY;
    process.env.CLAWTI_SERVICE_KEY = 'clawti-key';

    const app = new Hono();
    app.use('/console/*', serviceKeyAuth({ envNames: ['ALAN_SERVICE_KEY', 'CLAWTI_SERVICE_KEY'] }));
    app.get('/console/index.html', (c) => c.text('ok'));

    const res = await app.request('http://local/console/index.html', {
      headers: { 'x-service-key': 'clawti-key' },
    });
    expect(res.status).toBe(200);
  });
});

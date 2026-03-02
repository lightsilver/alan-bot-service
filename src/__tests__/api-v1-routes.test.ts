import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AlanEngine } from '../server/engine.js';
import { apiV1Routes } from '../server/routes/api-v1.js';
import type { AlanConfig } from '../types/actions.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../types/actions.js';

let tmpDir: string;
let engine: AlanEngine;

type Envelope<T> = {
  ok: boolean;
  data: T;
  error?: { code?: string; message?: string };
};

function makeConfig(workspacePath: string): AlanConfig {
  return {
    port: 3099,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'api-v1-test-agent',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
    debug_mode: true,
  };
}

function makeApp(target: AlanEngine): Hono {
  const app = new Hono();
  app.route('/', apiV1Routes(target));
  return app;
}

describe('api-v1 routes', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-api-v1-'));
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    engine = new AlanEngine(makeConfig(tmpDir));
  });

  afterEach(() => {
    engine.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns health payload in envelope format', async () => {
    const app = makeApp(engine);
    const res = await app.request('http://local/api/v1/health');
    const payload = await res.json() as Envelope<{
      status: string;
      uptime_s: number;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(typeof payload.data.uptime_s).toBe('number');
  });

  it('returns 400 for chat/messages when message is missing', async () => {
    const app = makeApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('BAD_REQUEST');
  });

  it('streams chat messages via SSE', async () => {
    const app = makeApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hello from test' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const body = await res.text();
    expect(body).toContain('event: start');
    expect(body).toContain('event: delta');
    expect(body).toContain('event: done');
    expect(body).toContain('"type":"done"');
  });

  it('returns 400 for chat/messages/stream when message is missing', async () => {
    const app = makeApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('BAD_REQUEST');
  });
});

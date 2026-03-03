import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AlanEngine } from '../server/engine.js';
import { apiV1Routes } from '../server/routes/api-v1.js';
import { ProactiveMessageStore } from '../server/routes/proactive.js';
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

async function uploadWorldbook(app: Hono, name: string): Promise<string> {
  const body = new FormData();
  body.set('worldbook', new File(
    [JSON.stringify({
      name,
      entries: [
        { keys: [`key-${name}`], content: `content-${name}`, enabled: true },
      ],
    })],
    `${name}.json`,
    { type: 'application/json' },
  ));

  const res = await app.request('http://local/api/v1/worldbooks/upload', {
    method: 'POST',
    body,
  });
  const payload = await res.json() as Envelope<{
    status: 'ok';
    worldbook: { id: string };
  }>;
  expect(res.status).toBe(201);
  expect(payload.ok).toBe(true);
  expect(typeof payload.data.worldbook.id).toBe('string');
  return payload.data.worldbook.id;
}

async function uploadPreset(app: Hono, name: string): Promise<string> {
  const body = new FormData();
  body.set('preset', new File(
    [JSON.stringify({
      temperature: 0.7,
      top_p: 0.9,
      prompts: [
        {
          identifier: `id-${name}`,
          name,
          role: 'system',
          content: `You are ${name}.`,
          marker: false,
          injection_position: 0,
          injection_depth: 0,
          injection_order: 100,
          forbid_overrides: false,
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100000,
          order: [
            { identifier: `id-${name}`, enabled: true },
            { identifier: 'chatHistory', enabled: true },
          ],
        },
      ],
    })],
    `${name}.json`,
    { type: 'application/json' },
  ));

  const res = await app.request('http://local/api/v1/presets/upload', {
    method: 'POST',
    body,
  });
  const payload = await res.json() as Envelope<{
    status: 'ok';
    preset: { id: string };
  }>;
  expect(res.status).toBe(201);
  expect(payload.ok).toBe(true);
  expect(typeof payload.data.preset.id).toBe('string');
  return payload.data.preset.id;
}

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

function makeApp(
  target: AlanEngine,
  proactiveStore?: ProactiveMessageStore,
): Hono {
  const app = new Hono();
  app.route('/', apiV1Routes(target, proactiveStore));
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
    expect(body).toContain('event: done');

    const doneMatch = body.match(/event: done\ndata: (.+)\n/);
    expect(doneMatch).not.toBeNull();
    const done = JSON.parse(doneMatch![1]) as {
      type: 'done';
      decision: 'reply' | 'hesitate' | 'suppress';
      reply: string;
    };
    expect(done.type).toBe('done');

    // `reply` should stream at least one delta; hesitate/suppress may only emit start+done.
    if (done.decision === 'reply') {
      expect(body).toContain('event: delta');
      expect(done.reply.length).toBeGreaterThan(0);
    } else {
      expect(body).not.toContain('event: delta');
      expect(done.reply).toBe('');
    }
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

  it('proxies proactive message APIs through /api/v1/proactive', async () => {
    const proactiveStore = new ProactiveMessageStore();
    const app = makeApp(engine, proactiveStore);

    const createRes = await app.request('http://local/api/v1/proactive/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'char-1',
        content: 'I miss you.',
        triggerType: 'emotion',
      }),
    });
    const createPayload = await createRes.json() as Envelope<{ id: string }>;
    expect(createRes.status).toBe(201);
    expect(createPayload.ok).toBe(true);
    const messageId = createPayload.data.id;
    expect(typeof messageId).toBe('string');

    const listRes = await app.request('http://local/api/v1/proactive/messages?unread=true');
    const listPayload = await listRes.json() as Envelope<{ messages: Array<{ id: string }> }>;
    expect(listRes.status).toBe(200);
    expect(listPayload.ok).toBe(true);
    expect(listPayload.data.messages.some((m) => m.id === messageId)).toBe(true);

    const statusRes = await app.request('http://local/api/v1/proactive/status');
    const statusPayload = await statusRes.json() as Envelope<{ unreadCount: number }>;
    expect(statusRes.status).toBe(200);
    expect(statusPayload.ok).toBe(true);
    expect(statusPayload.data.unreadCount).toBeGreaterThanOrEqual(1);

    const readRes = await app.request(
      `http://local/api/v1/proactive/messages/${messageId}/read`,
      { method: 'POST' },
    );
    const readPayload = await readRes.json() as Envelope<Record<string, never>>;
    expect(readRes.status).toBe(200);
    expect(readPayload.ok).toBe(true);

    const muteRes = await app.request(
      `http://local/api/v1/proactive/messages/${messageId}/mute`,
      { method: 'POST' },
    );
    const mutePayload = await muteRes.json() as Envelope<Record<string, never>>;
    expect(muteRes.status).toBe(200);
    expect(mutePayload.ok).toBe(true);
  });

  it('reloads memory extraction profile via api-v1 admin route', async () => {
    const app = makeApp(engine);
    const profilePath = path.join(tmpDir, 'internal', 'memory-extraction.json');

    fs.writeFileSync(profilePath, JSON.stringify({
      facts: [
        {
          pattern: 'city:\\s*([^\\n]+)',
          key: 'user.city',
          valueGroup: 1,
        },
      ],
    }), 'utf-8');

    const reloadRes = await app.request(
      'http://local/api/v1/admin/memory-extraction/reload',
      { method: 'POST' },
    );
    const reloadPayload = await reloadRes.json() as Envelope<{
      loaded: boolean;
      profile: { facts?: Array<{ key?: string }> };
    }>;
    expect(reloadRes.status).toBe(200);
    expect(reloadPayload.ok).toBe(true);
    expect(reloadPayload.data.loaded).toBe(true);
    expect(reloadPayload.data.profile.facts?.[0]?.key).toBe('user.city');

    engine.structuredMemoryStore.ingest('city: Hangzhou');
    const fact = engine.structuredMemoryStore.getPromptContext();
    expect(fact).toContain('user.city: Hangzhou');
  });

  it('updates commitment status via api-v1 memory route', async () => {
    const app = makeApp(engine);
    engine.structuredMemoryStore.addCommitment('明天提醒我准备面试', {
      dueAt: '2026-03-03T08:00:00.000Z',
    });

    const openBefore = await app.request('http://local/api/v1/memory/commitments?status=open');
    const openBeforePayload = await openBefore.json() as Envelope<{
      commitments: Array<{ id: number; status: string }>;
    }>;
    expect(openBefore.status).toBe(200);
    expect(openBeforePayload.ok).toBe(true);
    expect(openBeforePayload.data.commitments.length).toBeGreaterThanOrEqual(1);

    const targetId = openBeforePayload.data.commitments[0].id;
    const updateRes = await app.request(
      `http://local/api/v1/memory/commitments/${targetId}/status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      },
    );
    const updatePayload = await updateRes.json() as Envelope<{
      commitment: { id: number; status: string };
    }>;
    expect(updateRes.status).toBe(200);
    expect(updatePayload.ok).toBe(true);
    expect(updatePayload.data.commitment.status).toBe('done');

    const openAfter = await app.request('http://local/api/v1/memory/commitments?status=open');
    const openAfterPayload = await openAfter.json() as Envelope<{
      commitments: Array<{ id: number; status: string }>;
    }>;
    expect(openAfter.status).toBe(200);
    expect(openAfterPayload.ok).toBe(true);
    expect(openAfterPayload.data.commitments.some((c) => c.id === targetId)).toBe(false);
  });

  it('toggles worldbook and preset enabled state via api-v1 routes', async () => {
    const app = makeApp(engine);
    const worldbookId = await uploadWorldbook(app, `wb-${Date.now()}`);
    const presetId = await uploadPreset(app, `preset-${Date.now()}`);

    const disableWorldbookRes = await app.request(
      `http://local/api/v1/worldbooks/${worldbookId}/disable`,
      { method: 'POST' },
    );
    const disableWorldbookPayload = await disableWorldbookRes.json() as Envelope<{
      status: 'ok';
      worldbook: { id: string; enabled: boolean };
    }>;
    expect(disableWorldbookRes.status).toBe(200);
    expect(disableWorldbookPayload.ok).toBe(true);
    expect(disableWorldbookPayload.data.worldbook.enabled).toBe(false);

    const enableWorldbookRes = await app.request(
      `http://local/api/v1/worldbooks/${worldbookId}/enable`,
      { method: 'POST' },
    );
    const enableWorldbookPayload = await enableWorldbookRes.json() as Envelope<{
      status: 'ok';
      worldbook: { id: string; enabled: boolean };
    }>;
    expect(enableWorldbookRes.status).toBe(200);
    expect(enableWorldbookPayload.ok).toBe(true);
    expect(enableWorldbookPayload.data.worldbook.enabled).toBe(true);

    const disablePresetRes = await app.request(
      `http://local/api/v1/presets/${presetId}/disable`,
      { method: 'POST' },
    );
    const disablePresetPayload = await disablePresetRes.json() as Envelope<{
      status: 'ok';
      preset: { id: string; enabled: boolean };
    }>;
    expect(disablePresetRes.status).toBe(200);
    expect(disablePresetPayload.ok).toBe(true);
    expect(disablePresetPayload.data.preset.enabled).toBe(false);

    const enablePresetRes = await app.request(
      `http://local/api/v1/presets/${presetId}/enable`,
      { method: 'POST' },
    );
    const enablePresetPayload = await enablePresetRes.json() as Envelope<{
      status: 'ok';
      preset: { id: string; enabled: boolean };
    }>;
    expect(enablePresetRes.status).toBe(200);
    expect(enablePresetPayload.ok).toBe(true);
    expect(enablePresetPayload.data.preset.enabled).toBe(true);
  });

  it('normalizes debug simulate server errors with v1 error envelope', async () => {
    const app = makeApp(engine);
    const originalRun = engine.run;
    (engine as { run: typeof engine.run }).run = async () => {
      throw new Error('forced simulate failure');
    };

    try {
      const res = await app.request('http://local/api/v1/debug/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trigger: 'user_message',
          content: 'hello',
        }),
      });
      const payload = await res.json() as Envelope<Record<string, unknown>>;

      expect(res.status).toBe(500);
      expect(payload.ok).toBe(false);
      expect(payload.error?.code).toBe('HTTP_500');
      expect(payload.error?.message).toContain('forced simulate failure');
    } finally {
      (engine as { run: typeof engine.run }).run = originalRun;
    }
  });
});

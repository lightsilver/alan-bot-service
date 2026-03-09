import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AlanEngine } from '../engine.js';
import type { TriggerType } from '../../types/actions.js';
import { cardRoutes } from './cards.js';
import { presetRoutes } from './presets.js';
import { worldbookRoutes } from './worldbooks.js';
import { modelRoutes } from './models.js';
import { chatRoutes } from './chat.js';
import { debugRoutes } from './debug.js';
import { adminRoutes } from './admin.js';
import { ProactiveMessageStore, proactiveRoutes } from './proactive.js';
import { buildSchema } from '../schema-registry.js';
import fs from 'node:fs';
import path from 'node:path';
import type { AlanConfig } from '../../types/actions.js';

type ErrorPayload = {
  code: string;
  message: string;
  details?: unknown;
};

function normalizeError(payload: unknown, status: number): ErrorPayload {
  let message = `Request failed with status ${status}`;
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.error === 'string') {
      message = obj.error;
    } else if (obj.error && typeof obj.error === 'object') {
      const nested = obj.error as Record<string, unknown>;
      if (typeof nested.message === 'string') message = nested.message;
    } else if (typeof obj.message === 'string') {
      message = obj.message;
    }
  }

  return {
    code: `HTTP_${status}`,
    message,
    details: payload,
  };
}

async function readPayload(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text };
  }
}

async function wrapForward(c: {
  json: (obj: unknown, status?: number) => Response;
}, res: Response): Promise<Response> {
  const payload = await readPayload(res);
  if (res.ok) {
    return c.json({ ok: true, data: payload }, res.status);
  }
  return c.json({ ok: false, error: normalizeError(payload, res.status) }, res.status);
}

async function wrapForwardFlattenEnvelope(c: {
  json: (obj: unknown, status?: number) => Response;
}, res: Response): Promise<Response> {
  const payload = await readPayload(res);
  if (res.ok) {
    if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      if (obj.ok === true && 'data' in obj) {
        return c.json({ ok: true, data: obj.data }, res.status);
      }
    }
    return c.json({ ok: true, data: payload }, res.status);
  }
  return c.json({ ok: false, error: normalizeError(payload, res.status) }, res.status);
}

async function forward(
  app: Hono,
  targetPath: string,
  c: { req: { raw: Request } },
  method: string,
): Promise<Response> {
  const headers = new Headers(c.req.raw.headers);
  headers.delete('host');
  headers.delete('content-length');

  let body: ArrayBuffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    body = await c.req.raw.arrayBuffer();
  }

  const req = new Request(`http://internal${targetPath}`, {
    method,
    headers,
    body,
  });
  return app.request(req);
}

type ChatMessageBody = {
  message?: string;
  trigger?: TriggerType;
  timestamp?: string;
  metadata?: Record<string, unknown>;
};

type GoalMissionBody = {
  user_id?: string;
  primary_goal_id?: string;
  secondary_goal_id?: string;
};

type GoalUserBody = {
  user_id?: string;
};

function attachClientIdMetadata(
  req: Request,
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const clientId = req.headers.get('x-alan-client-id')?.trim();
  if (!clientId) return metadata;
  return {
    ...(metadata ?? {}),
    client_id: clientId,
  };
}

function resolveClientUserId(
  req: Request,
  explicitUserId?: string,
): string | undefined {
  const explicit = explicitUserId?.trim();
  if (explicit) return explicit;
  const clientId = req.headers.get('x-alan-client-id')?.trim();
  return clientId || undefined;
}

export function apiV1Routes(
  engine: AlanEngine,
  proactiveStore: ProactiveMessageStore = new ProactiveMessageStore(),
) {
  const app = new Hono();

  // Reuse existing route implementations and normalize output shape.
  const cardsApp = cardRoutes(engine);
  const presetsApp = presetRoutes(engine);
  const worldbooksApp = worldbookRoutes(engine);
  const modelsApp = modelRoutes(engine);
  const chatApp = chatRoutes(engine);
  const debugApp = debugRoutes(engine);
  const adminApp = adminRoutes(engine);
  const proactiveApp = proactiveRoutes(proactiveStore);

  // ---- Health / State / Metrics ----
  app.get('/api/v1/health', (c) => {
    return c.json({
      ok: true,
      data: {
        status: 'ok',
        agent_id: engine.config.agent_id,
        uptime_s: Math.floor(process.uptime()),
      },
    });
  });

  app.get('/api/v1/state', async (c) => {
    const res = await forward(debugApp, '/debug/state', c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/schema', (c) => {
    return c.json({ ok: true, data: buildSchema(engine.config) });
  });

  // ---- Config persistence ----
  const OVERRIDABLE_KEYS: ReadonlySet<keyof AlanConfig> = new Set([
    'fire_threshold', 'user_message_increment', 'session_timeout_hours',
    'wi_weights', 'wi_activation_threshold',
    'system1_base_url', 'system2_base_url', 'system1_model', 'system2_model',
    's1_api_key', 's1_timeout_ms', 's2_api_key', 's2_timeout_ms',
    's2_degrade_style', 's2_max_tokens',
    'character_language', 'output_style', 'companion_mode',
    'disabled_guards', 'sampling_preset',
    'system1_api_format', 'system2_api_format',
    'debug_mode', 'merge_window_ms',
    'embedding_url', 'embedding_api_key', 'embedding_model',
    'proactive_base_minutes', 'proactive_timezone_offset_hours',
    'proactive_min_minutes', 'proactive_max_minutes',
    'proactive_cooldown_emotion_hours', 'proactive_cooldown_idle_hours',
    'proactive_cooldown_night_checkin_hours', 'proactive_cooldown_commitment_due_hours',
    'proactive_quiet_hours_start', 'proactive_quiet_hours_end',
    'proactive_quiet_hours_urgent_confidence',
  ] as const);

  function configFilePath(): string {
    return path.join(engine.config.workspace_path, 'config.json');
  }

  function readOverrides(): Record<string, unknown> {
    const fp = configFilePath();
    if (!fs.existsSync(fp)) return {};
    try {
      return JSON.parse(fs.readFileSync(fp, 'utf-8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  function writeOverrides(overrides: Record<string, unknown>): void {
    const fp = configFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(overrides, null, 2), 'utf-8');
  }

  function applyOverridesToEngine(overrides: Record<string, unknown>): void {
    const cfg = engine.config as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(overrides)) {
      if (OVERRIDABLE_KEYS.has(key as keyof AlanConfig)) {
        cfg[key] = value;
      }
    }
  }

  app.get('/api/v1/config', (c) => {
    return c.json({ ok: true, data: readOverrides() });
  });

  app.post('/api/v1/config', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body || typeof body !== 'object') {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'Request body must be a JSON object' },
      }, 400);
    }

    // Filter to only overridable keys
    const filtered: Record<string, unknown> = {};
    const rejected: string[] = [];
    for (const [key, value] of Object.entries(body)) {
      if (OVERRIDABLE_KEYS.has(key as keyof AlanConfig)) {
        filtered[key] = value;
      } else {
        rejected.push(key);
      }
    }

    // Merge with existing overrides
    const existing = readOverrides();
    const merged = { ...existing, ...filtered };
    writeOverrides(merged);

    // Apply to the live engine config
    applyOverridesToEngine(merged);

    return c.json({
      ok: true,
      data: {
        saved: Object.keys(filtered),
        rejected,
        overrides: merged,
      },
    });
  });

  app.get('/api/v1/metrics', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/metrics${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Cards ----
  app.get('/api/v1/cards', async (c) => {
    const res = await forward(cardsApp, '/admin/cards', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/upload', async (c) => {
    const res = await forward(cardsApp, '/admin/cards/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/cards/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(cardsApp, `/admin/cards/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(cardsApp, `/admin/cards/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Presets ----
  app.get('/api/v1/presets', async (c) => {
    const res = await forward(presetsApp, '/admin/presets', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/upload', async (c) => {
    const res = await forward(presetsApp, '/admin/presets/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/presets/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/enable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/enable`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/disable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/disable`, c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Worldbooks ----
  app.get('/api/v1/worldbooks', async (c) => {
    const res = await forward(worldbooksApp, '/admin/worldbooks', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/upload', async (c) => {
    const res = await forward(worldbooksApp, '/admin/worldbooks/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/worldbooks/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/enable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/enable`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/disable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/disable`, c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Models ----
  app.get('/api/v1/models', async (c) => {
    const res = await forward(modelsApp, '/admin/models', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models/parse', async (c) => {
    const res = await forward(modelsApp, '/admin/models/parse', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models/probe', async (c) => {
    const res = await forward(modelsApp, '/admin/models/probe', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models', async (c) => {
    const res = await forward(modelsApp, '/admin/models', c, 'POST');
    return wrapForward(c, res);
  });

  app.put('/api/v1/models/active', async (c) => {
    const res = await forward(modelsApp, '/admin/models/active', c, 'PUT');
    return wrapForward(c, res);
  });

  app.delete('/api/v1/models/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(modelsApp, `/admin/models/${id}`, c, 'DELETE');
    return wrapForward(c, res);
  });

  // ---- Chat ----
  app.get('/api/v1/chat/sessions', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(chatApp, `/chat/sessions${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/chat/history', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(chatApp, `/chat/history${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/chat/messages', async (c) => {
    const body = await c.req.json<ChatMessageBody>().catch(() => null);

    if (!body?.message || body.message.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'message is required' },
      }, 400);
    }

    try {
      const result = await engine.inbox.submit({
        trigger: body.trigger ?? 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: attachClientIdMetadata(c.req.raw, body.metadata),
      });
      return c.json({
        ok: true,
        data: {
          trace_id: result.trace_id,
          decision: result.decision,
          reply: result.reply ?? '',
          segments: result.segments,
          delivery_mode: result.delivery_mode,
          merged_messages: result.merged_messages,
          artifact_bundle: result.artifact_bundle,
          actions: result.actions,
          impulse: result.impulse,
          emotion: result.emotion,
          goal_runtime: result.goal_runtime,
          kernel_entry: result.kernel_entry,
          metrics: result.metrics,
        },
      });
    } catch (err) {
      console.error('[api-v1] /chat/messages failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.get('/api/v1/public-profile', async (c) => {
    try {
      const userId = c.req.query('user_id')?.trim() || undefined;
      const result = await engine.getPublicProfile({ user_id: userId });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /public-profile failed:', err);
      return c.json({
        ok: false,
        error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) },
      }, 500);
    }
  });

  app.get('/api/v1/plaza/read', async (c) => {
    const userId = c.req.query('user_id');
    if (!userId || userId.trim().length === 0) {
      return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'user_id is required' } }, 400);
    }

    try {
      const result = await engine.getPlazaReadModel({ user_id: userId });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /plaza/read failed:', err);
      return c.json({
        ok: false,
        error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) },
      }, 500);
    }
  });

  app.post('/api/v1/chat/messages/stream', async (c) => {
    const body = await c.req.json<ChatMessageBody>().catch(() => null);

    if (!body?.message || body.message.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'message is required' },
      }, 400);
    }

    try {
      const result = await engine.inbox.submit({
        trigger: body.trigger ?? 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: attachClientIdMetadata(c.req.raw, body.metadata),
      });

      return streamSSE(c, async (sse) => {
        await sse.writeSSE({
          event: 'start',
          data: JSON.stringify({
            type: 'start',
            trace_id: result.trace_id,
            decision: result.decision,
          }),
        });

        let reply = '';
        let usage: { input_tokens: number; output_tokens: number } | null = null;

        if (result.stream) {
          for await (const chunk of result.stream) {
            if (chunk.type === 'text_delta' && chunk.text) {
              reply += chunk.text;
              await sse.writeSSE({
                event: 'delta',
                data: JSON.stringify({
                  type: 'delta',
                  text: chunk.text,
                }),
              });
            } else if (chunk.type === 'stop' && chunk.usage) {
              usage = chunk.usage;
            }
          }
        } else if (result.reply) {
          reply = result.reply;
          await sse.writeSSE({
            event: 'delta',
            data: JSON.stringify({
              type: 'delta',
              text: result.reply,
            }),
          });
        }

        const finalReply = reply || result.reply || '';
        await sse.writeSSE({
          event: 'done',
          data: JSON.stringify({
            type: 'done',
            trace_id: result.trace_id,
            decision: result.decision,
            reply: finalReply,
            segments: result.segments,
            delivery_mode: result.delivery_mode,
            merged_messages: result.merged_messages,
            artifact_bundle: result.artifact_bundle,
            usage,
            actions: result.actions,
            impulse: result.impulse,
            emotion: result.emotion,
            goal_runtime: result.goal_runtime,
            kernel_entry: result.kernel_entry,
            metrics: result.metrics,
          }),
        });
      });
    } catch (err) {
      console.error('[api-v1] /chat/messages/stream failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  // ---- Proactive ----
  app.get('/api/v1/proactive/messages', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(proactiveApp, `/proactive/messages${search}`, c, 'GET');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.get('/api/v1/proactive/status', async (c) => {
    const res = await forward(proactiveApp, '/proactive/status', c, 'GET');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/messages/:id/read', async (c) => {
    const id = c.req.param('id');
    const res = await forward(proactiveApp, `/proactive/messages/${id}/read`, c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/messages/:id/mute', async (c) => {
    const id = c.req.param('id');
    const res = await forward(proactiveApp, `/proactive/messages/${id}/mute`, c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/messages', async (c) => {
    const res = await forward(proactiveApp, '/proactive/messages', c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.get('/api/v1/proactive/policy', async (c) => {
    const res = await forward(adminApp, '/admin/proactive/policy', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy', async (c) => {
    const res = await forward(adminApp, '/admin/proactive/policy', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy/reset', async (c) => {
    const res = await forward(adminApp, '/admin/proactive/policy/reset', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/policy/templates', async (c) => {
    const res = await forward(adminApp, '/admin/proactive/policy/templates', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy/templates/:id/apply', async (c) => {
    const id = c.req.param('id');
    const res = await forward(adminApp, `/admin/proactive/policy/templates/${id}/apply`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/policy/audit', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/proactive/policy/audit${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/evaluate', async (c) => {
    const res = await forward(adminApp, '/admin/proactive/evaluate', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/evaluate', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/proactive/evaluate${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Goals ----
  app.get('/api/v1/goals/state', async (c) => {
    const reqUrl = new URL(c.req.raw.url);
    const queryUserId = reqUrl.searchParams.get('user_id') ?? undefined;
    const resolvedUserId = resolveClientUserId(c.req.raw, queryUserId);
    const search = resolvedUserId
      ? `?user_id=${encodeURIComponent(resolvedUserId)}`
      : reqUrl.search;
    const res = await forward(adminApp, `/admin/goals/state${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/goals/audit', async (c) => {
    const reqUrl = new URL(c.req.raw.url);
    const queryUserId = reqUrl.searchParams.get('user_id') ?? undefined;
    const resolvedUserId = resolveClientUserId(c.req.raw, queryUserId);
    if (resolvedUserId) {
      reqUrl.searchParams.set('user_id', resolvedUserId);
    }
    const search = reqUrl.searchParams.toString();
    const res = await forward(
      adminApp,
      `/admin/goals/audit${search ? `?${search}` : ''}`,
      c,
      'GET',
    );
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission', async (c) => {
    const body = await c.req.json<GoalMissionBody>().catch(() => ({} as GoalMissionBody));
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const requestBody: GoalMissionBody = {
      ...body,
      user_id: resolvedUserId,
    };
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    }));
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission/clear', async (c) => {
    const body = await c.req.json<GoalUserBody>().catch(() => ({} as GoalUserBody));
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: resolvedUserId }),
    }));
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission/swap', async (c) => {
    const body = await c.req.json<GoalUserBody>().catch(() => ({} as GoalUserBody));
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: resolvedUserId }),
    }));
    return wrapForward(c, res);
  });

  app.get('/api/v1/goals/config', async (c) => {
    const res = await forward(adminApp, '/admin/goals/config', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/config', async (c) => {
    const res = await forward(adminApp, '/admin/goals/config', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/config/validate', async (c) => {
    const res = await forward(adminApp, '/admin/goals/config/validate', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Testing ----
  app.get('/api/v1/testing/reply-mode', async (c) => {
    const res = await forward(adminApp, '/admin/testing/reply-mode', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/testing/reply-mode', async (c) => {
    const res = await forward(adminApp, '/admin/testing/reply-mode', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Companion Memory / Admin ----
  app.get('/api/v1/memory/commitments', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/commitments${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/memory/snapshot', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/memory/snapshot${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/memory/persist-stats', async (c) => {
    const res = await forward(adminApp, '/admin/memory/persist-stats', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/memory/persist-stats/reset', async (c) => {
    const res = await forward(adminApp, '/admin/memory/persist-stats/reset', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/memory/commitments/:id/status', async (c) => {
    const id = c.req.param('id');
    const res = await forward(adminApp, `/admin/commitments/${id}/status`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/admin/memory-extraction', async (c) => {
    const res = await forward(adminApp, '/admin/memory-extraction', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/admin/memory-extraction/reload', async (c) => {
    const res = await forward(adminApp, '/admin/memory-extraction/reload', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Debug ----
  app.post('/api/v1/debug/simulate', async (c) => {
    const res = await forward(adminApp, '/admin/simulate', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/behavior/public-life/simulate', async (c) => {
    const res = await forward(adminApp, '/admin/behavior/public-life/simulate', c, 'POST');
    return wrapForward(c, res);
  });


  app.get('/api/v1/debug/control-plane/runtime', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/control-plane/runtime${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/control-plane/public-profile', async (c) => {
    const res = await forward(debugApp, '/debug/control-plane/public-profile', c, 'GET');
    return wrapForward(c, res);
  });


  app.get('/api/v1/debug/control-plane/compare', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/control-plane/compare${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/traces', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/traces${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/traces/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(debugApp, `/debug/traces/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/wi/explain', async (c) => {
    const res = await forward(debugApp, '/debug/wi/explain', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/faults', async (c) => {
    const res = await forward(debugApp, '/debug/faults', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/faults', async (c) => {
    const res = await forward(debugApp, '/debug/faults', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/faults/presets', async (c) => {
    const res = await forward(debugApp, '/debug/faults/presets', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/faults/presets/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(debugApp, `/debug/faults/presets/${id}`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/export', async (c) => {
    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/export${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Custom Emotions ----
  app.get('/api/v1/custom-emotions', async (c) => {
    const res = await forward(adminApp, '/admin/custom-emotions', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/custom-emotions', async (c) => {
    const res = await forward(adminApp, '/admin/custom-emotions', c, 'POST');
    return wrapForward(c, res);
  });

  return app;
}

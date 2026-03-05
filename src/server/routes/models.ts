/**
 * Model Registry — CRUD for S1/S2 model configurations.
 * Stored in workspace/internal/models.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { AlanEngine } from '../engine.js';

export interface ModelEntry {
  id: string;
  label: string;
  base_url: string;
  api_key?: string;
  model_id: string;
  api_format?: 'anthropic' | 'openai';
  role: 's1' | 's2';
  added_at: string;
}

interface ModelRegistry {
  models: ModelEntry[];
  active: { s1?: string; s2?: string };
}

type ApiFormat = 'anthropic' | 'openai';

type ParseProviderResult = {
  status: 'ok' | 'error';
  base_url: string | null;
  api_key: string | null;
  model: string | null;
  api_format: ApiFormat;
  parser: 'heuristic';
  warning?: string;
  error?: string;
};

type ProbeProviderResult = {
  status: 'ok' | 'error';
  detected_format: ApiFormat | 'unknown';
  models?: string[];
  test_reply?: string;
  error?: string;
};

const PROBE_TIMEOUT_MS = 8_000;

function registryPath(workspace: string): string {
  return path.join(workspace, 'internal', 'models.json');
}

function loadRegistry(workspace: string): ModelRegistry {
  const p = registryPath(workspace);
  if (fs.existsSync(p)) {
    return JSON.parse(fs.readFileSync(p, 'utf-8')) as ModelRegistry;
  }
  return { models: [], active: {} };
}

function saveRegistry(workspace: string, registry: ModelRegistry): void {
  const p = registryPath(workspace);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(registry, null, 2), 'utf-8');
}

function normalizeBaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim() ?? '';
  if (!value) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const parsed = new URL(withProtocol);
    const normalizedPath = parsed.pathname
      .replace(/\/v1\/(messages|chat\/completions|models).*$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${normalizedPath}`;
  } catch {
    return null;
  }
}

function resolveApiPath(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedBase.endsWith('/v1') && normalizedPath.startsWith('/v1/')) {
    return `${normalizedBase}${normalizedPath.slice(3)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

function parseProviderHeuristic(text: string, parseApiKeyConfigured: boolean): ParseProviderResult {
  const raw = text.trim();
  if (!raw) {
    return {
      status: 'error',
      base_url: null,
      api_key: null,
      model: null,
      api_format: 'openai',
      parser: 'heuristic',
      error: 'text is required',
    };
  }

  const urlEnvMatch = raw.match(
    /(?:BASE_URL|BASEURL|API_URL|ENDPOINT|base_url|baseUrl|url)\s*[=:"']+\s*["']?(https?:\/\/[^\s"'`]+)/i,
  );
  const urlMatch = raw.match(/(https?:\/\/[^\s"'`<>]+)/);
  const baseUrl = normalizeBaseUrl(urlEnvMatch?.[1] ?? urlMatch?.[1]);

  const keyEnvMatch = raw.match(
    /(?:API_KEY|AUTH_TOKEN|TOKEN|APIKEY|api_key|apiKey|key)\s*[=:"']+\s*["']?([A-Za-z0-9._-]{10,})/i,
  );
  const skMatch = raw.match(/\b(sk-[A-Za-z0-9._-]{10,})/);
  const bearerMatch = raw.match(/Authorization\s*:\s*Bearer\s+([A-Za-z0-9._-]{10,})/i);
  const xApiKeyMatch = raw.match(/x-api-key\s*:\s*([A-Za-z0-9._-]{10,})/i);
  const apiKey = keyEnvMatch?.[1] ?? skMatch?.[1] ?? bearerMatch?.[1] ?? xApiKeyMatch?.[1] ?? null;

  const modelPatterns = [
    /"model"\s*:\s*"([^"]+)"/i,
    /\bmodel\s*=\s*['"]?([A-Za-z0-9._:/-]+)['"]?/i,
    /--model\s+([A-Za-z0-9._:/-]+)/i,
    /\b(?:openai_model|custom_model)\s*[:=]\s*['"]([^'"]+)['"]/i,
  ];
  let model: string | null = null;
  for (const pattern of modelPatterns) {
    const m = raw.match(pattern);
    if (m?.[1]) {
      model = m[1];
      break;
    }
  }

  let apiFormat: ApiFormat = 'openai';
  const lower = raw.toLowerCase();
  if (
    lower.includes('/v1/messages')
    || lower.includes('anthropic-version')
    || lower.includes('x-api-key')
  ) {
    apiFormat = 'anthropic';
  } else if (lower.includes('/v1/chat/completions') || lower.includes('authorization: bearer')) {
    apiFormat = 'openai';
  }

  if (!baseUrl) {
    return {
      status: 'error',
      base_url: null,
      api_key: apiKey,
      model,
      api_format: apiFormat,
      parser: 'heuristic',
      warning: parseApiKeyConfigured ? undefined : 'ALAN_PARSE_LLM_API_KEY not configured, using heuristic parser',
      error: 'Could not extract base_url from text',
    };
  }

  return {
    status: 'ok',
    base_url: baseUrl,
    api_key: apiKey,
    model,
    api_format: apiFormat,
    parser: 'heuristic',
    warning: parseApiKeyConfigured ? undefined : 'ALAN_PARSE_LLM_API_KEY not configured, using heuristic parser',
  };
}

async function fetchWithTimeout(
  input: string | URL | Request,
  init: RequestInit,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function extractModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  const list = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.models)
      ? obj.models
      : [];
  return list
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const id = (item as Record<string, unknown>).id;
        if (typeof id === 'string') return id;
      }
      return null;
    })
    .filter((id): id is string => !!id);
}

async function probeOpenAI(baseUrl: string, apiKey?: string): Promise<ProbeProviderResult | null> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  try {
    const modelsRes = await fetchWithTimeout(resolveApiPath(baseUrl, '/v1/models'), {
      method: 'GET',
      headers,
    });
    if (!modelsRes.ok) return null;
    const modelsPayload = await modelsRes.json().catch(() => null);
    const models = extractModelIds(modelsPayload);

    const probeModel = models[0] ?? 'gpt-4o-mini';
    const probeRes = await fetchWithTimeout(resolveApiPath(baseUrl, '/v1/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: probeModel,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 8,
        temperature: 0,
      }),
    });
    if (!probeRes.ok) {
      return null;
    }

    let testReply: string | undefined;
    const probePayload = await probeRes.json().catch(() => null) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    } | null;
    const content = probePayload?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim().length > 0) {
      testReply = content;
    }

    return {
      status: 'ok',
      detected_format: 'openai',
      models,
      test_reply: testReply,
    };
  } catch {
    return null;
  }
}

async function probeAnthropic(baseUrl: string, apiKey?: string): Promise<ProbeProviderResult | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (apiKey) headers['x-api-key'] = apiKey;

  try {
    const modelsRes = await fetchWithTimeout(resolveApiPath(baseUrl, '/v1/models'), {
      method: 'GET',
      headers,
    });
    if (!modelsRes.ok) return null;
    const modelsPayload = await modelsRes.json().catch(() => null);
    const models = extractModelIds(modelsPayload);
    const fallbackModel = models[0] ?? 'claude-3-5-haiku-latest';

    const probeRes = await fetchWithTimeout(resolveApiPath(baseUrl, '/v1/messages'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: fallbackModel,
        max_tokens: 8,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    if (!probeRes.ok) return null;
    const probePayload = await probeRes.json().catch(() => null) as {
      content?: Array<{ type?: string; text?: string }>;
    } | null;
    const text = probePayload?.content?.find((item) => item.type === 'text')?.text;

    return {
      status: 'ok',
      detected_format: 'anthropic',
      models,
      test_reply: typeof text === 'string' && text.trim().length > 0 ? text : undefined,
    };
  } catch {
    return null;
  }
}

export function modelRoutes(engine: AlanEngine) {
  const app = new Hono();
  const ws = engine.config.workspace_path;

  // List all models + active info
  app.get('/admin/models', (c) => {
    const registry = loadRegistry(ws);
    return c.json(registry);
  });

  // Parse pasted config text into provider fields.
  app.post('/admin/models/parse', async (c) => {
    const body = await c.req.json<{ text?: string }>().catch(() => null);
    if (!body || typeof body.text !== 'string') {
      return c.json({ error: 'text is required' }, 400);
    }
    const result = parseProviderHeuristic(
      body.text,
      !!engine.config.parse_llm_api_key,
    );
    return c.json(result);
  });

  // Probe provider connectivity and detect OpenAI/Anthropic format.
  app.post('/admin/models/probe', async (c) => {
    const body = await c.req.json<{ base_url?: string; api_key?: string }>().catch(() => null);
    if (!body || typeof body.base_url !== 'string' || body.base_url.trim().length === 0) {
      return c.json({ error: 'base_url is required' }, 400);
    }
    const baseUrl = normalizeBaseUrl(body.base_url);
    if (!baseUrl) {
      return c.json({
        status: 'error',
        detected_format: 'unknown',
        error: 'Invalid base_url',
      } satisfies ProbeProviderResult);
    }

    const openai = await probeOpenAI(baseUrl, body.api_key);
    if (openai) return c.json(openai);

    const anthropic = await probeAnthropic(baseUrl, body.api_key);
    if (anthropic) return c.json(anthropic);

    return c.json({
      status: 'error',
      detected_format: 'unknown',
      error: 'Could not detect API format. Check base_url and api_key.',
    } satisfies ProbeProviderResult);
  });

  // Add a model
  app.post('/admin/models', async (c) => {
    const body = await c.req.json<{
      label: string;
      base_url: string;
      api_key?: string;
      model_id: string;
      api_format?: 'anthropic' | 'openai';
      role: 's1' | 's2';
    }>();

    if (!body.label || !body.base_url || !body.model_id || !body.role) {
      return c.json({ error: 'label, base_url, model_id, role are required' }, 400);
    }
    if (body.role !== 's1' && body.role !== 's2') {
      return c.json({ error: 'role must be "s1" or "s2"' }, 400);
    }

    const entry: ModelEntry = {
      id: randomUUID(),
      label: body.label,
      base_url: body.base_url,
      api_key: body.api_key,
      model_id: body.model_id,
      api_format: body.api_format,
      role: body.role,
      added_at: new Date().toISOString(),
    };

    const registry = loadRegistry(ws);
    registry.models.push(entry);
    saveRegistry(ws, registry);

    return c.json({ status: 'ok', model: entry }, 201);
  });

  // Set active model for a role
  app.put('/admin/models/active', async (c) => {
    const body = await c.req.json<{ role: 's1' | 's2'; id: string }>();

    if (!body.role || !body.id) {
      return c.json({ error: 'role and id are required' }, 400);
    }

    const registry = loadRegistry(ws);
    const model = registry.models.find(m => m.id === body.id);
    if (!model) {
      return c.json({ error: 'model not found' }, 404);
    }
    if (model.role !== body.role) {
      return c.json({ error: `model "${model.label}" is role ${model.role}, not ${body.role}` }, 400);
    }

    registry.active[body.role] = body.id;
    saveRegistry(ws, registry);

    // Apply to running engine
    engine.applyModelOverride(body.role, model);

    return c.json({ status: 'ok', active: registry.active });
  });

  // Delete a model
  app.delete('/admin/models/:id', (c) => {
    const id = c.req.param('id');
    const registry = loadRegistry(ws);
    const idx = registry.models.findIndex(m => m.id === id);
    if (idx === -1) {
      return c.json({ error: 'model not found' }, 404);
    }

    const removed = registry.models.splice(idx, 1)[0];

    // Clear active reference if this was active
    if (registry.active.s1 === id) delete registry.active.s1;
    if (registry.active.s2 === id) delete registry.active.s2;

    saveRegistry(ws, registry);
    return c.json({ status: 'ok', removed });
  });

  return app;
}

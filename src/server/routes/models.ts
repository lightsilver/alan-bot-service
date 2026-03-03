/**
 * Model Registry — CRUD for S1/S2 model configurations.
 * Stored in workspace/internal/models.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { AlanEngine } from '../engine.js';

export type ApiFormat = 'anthropic' | 'openai';

export interface ModelEntry {
  id: string;
  label: string;
  base_url: string;
  api_key?: string;
  model_id: string;
  role: 's1' | 's2';
  api_format: ApiFormat;
  added_at: string;
}

interface ModelRegistry {
  models: ModelEntry[];
  active: { s1?: string; s2?: string };
}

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

function inferApiFormat(text: string, urlPath: string): ApiFormat {
  const lowered = text.toLowerCase();
  if (urlPath.includes('/v1/messages') || lowered.includes('anthropic-version')) {
    return 'anthropic';
  }
  return 'openai';
}

function normalizeBaseUrl(urlText: string): string | null {
  const cleaned = urlText.replace(/[",'\s]+$/g, '');
  try {
    const parsed = new URL(cleaned);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

function heuristicParseConfig(text: string): {
  base_url: string | null;
  api_key: string | null;
  model: string | null;
  api_format: ApiFormat;
} {
  const urlMatch = text.match(/https?:\/\/[^\s"'`]+/i);
  const fullUrl = urlMatch?.[0] ?? '';
  const baseUrl = fullUrl ? normalizeBaseUrl(fullUrl) : null;
  const urlPath = fullUrl
    ? (() => {
        try {
          return new URL(fullUrl).pathname.toLowerCase();
        } catch {
          return '';
        }
      })()
    : '';

  const bearerMatch = text.match(/authorization\s*:\s*bearer\s+([^\s"'`]+)/i)
    ?? text.match(/bearer\s+([^\s"'`]+)/i);
  const xApiKeyMatch = text.match(/x-api-key\s*[:=]\s*["']?([^\s"']+)/i);
  const envKeyMatch = text.match(/[A-Z_]*API_KEY\s*=\s*["']?([^\s"']+)/);
  const skMatch = text.match(/\b(sk-[A-Za-z0-9._-]+)\b/);
  const apiKey = bearerMatch?.[1]
    ?? xApiKeyMatch?.[1]
    ?? envKeyMatch?.[1]
    ?? skMatch?.[1]
    ?? null;

  const jsonModelMatch = text.match(/"model"\s*:\s*"([^"]+)"/i)
    ?? text.match(/'model'\s*:\s*'([^']+)'/i);
  const envModelMatch = text.match(/[A-Z_]*(MODEL|MODEL_ID)\s*=\s*["']?([^\s"']+)/i);
  const cliModelMatch = text.match(/--model\s+([^\s"'`]+)/i);
  const model = jsonModelMatch?.[1]
    ?? envModelMatch?.[2]
    ?? cliModelMatch?.[1]
    ?? null;

  return {
    base_url: baseUrl,
    api_key: apiKey,
    model,
    api_format: inferApiFormat(text, urlPath),
  };
}

export function modelRoutes(engine: AlanEngine) {
  const app = new Hono();
  const ws = engine.config.workspace_path;

  // LLM-based config parsing — extract base_url, api_key, model from arbitrary pasted text
  app.post('/admin/models/parse', async (c) => {
    const body = await c.req.json<{ text: string }>();
    if (!body.text) {
      return c.json({ error: 'text is required' }, 400);
    }

    const { parse_llm_base_url, parse_llm_api_key, parse_llm_model } = engine.config;
    if (!parse_llm_api_key) {
      const parsed = heuristicParseConfig(body.text);
      return c.json({
        status: 'ok',
        ...parsed,
        parser: 'heuristic',
      });
    }

    const url = `${(parse_llm_base_url ?? 'https://api.siliconflow.cn').replace(/\/$/, '')}/v1/chat/completions`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${parse_llm_api_key}`,
        },
        body: JSON.stringify({
          model: parse_llm_model ?? 'Pro/moonshotai/Kimi-K2.5',
          max_tokens: 300,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: `You are a config parser. Extract LLM provider connection info from the user's pasted text.
Return ONLY valid JSON with these fields:
{
  "base_url": "the API base URL without path (e.g. https://api.siliconflow.cn)",
  "api_key": "the API key or auth token",
  "model": "the model name/ID if mentioned",
  "api_format": "openai or anthropic — infer from the URL and request format"
}

Rules:
- Strip /v1/chat/completions, /v1/messages, etc. from the URL to get base_url
- For curl commands, extract from --url and Authorization header
- For env exports, extract from variable values
- For JSON configs, extract from the fields
- If api_format unclear, default to "openai" for /chat/completions URLs, "anthropic" for /messages URLs
- If a field is not found, use null
- Return ONLY the JSON object, no markdown, no explanation`,
            },
            { role: 'user', content: body.text },
          ],
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return c.json({ error: `Parse LLM returned ${res.status}: ${errText.slice(0, 200)}` }, 502);
      }

      const data = await res.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };

      const raw = data.choices?.[0]?.message?.content?.trim();
      if (!raw) {
        return c.json({ error: 'Parse LLM returned empty response' }, 502);
      }

      // Extract JSON from the response (strip markdown fences if present)
      const jsonStr = raw.replace(/^```json?\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        return c.json({ error: `Parse LLM returned invalid JSON: ${raw.slice(0, 200)}` }, 502);
      }

      return c.json({
        status: 'ok',
        base_url: typeof parsed.base_url === 'string' ? parsed.base_url : null,
        api_key: typeof parsed.api_key === 'string' ? parsed.api_key : null,
        model: typeof parsed.model === 'string' ? parsed.model : null,
        api_format: parsed.api_format === 'anthropic' ? 'anthropic' : 'openai',
      });
    } catch (err) {
      const parsed = heuristicParseConfig(body.text);
      return c.json({
        status: 'ok',
        ...parsed,
        parser: 'heuristic',
        warning: `Parse LLM call failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // List all models + active info
  app.get('/admin/models', (c) => {
    const registry = loadRegistry(ws);
    return c.json(registry);
  });

  // Add a model
  app.post('/admin/models', async (c) => {
    const body = await c.req.json<{
      label: string;
      base_url: string;
      api_key?: string;
      model_id: string;
      role: 's1' | 's2';
      api_format?: ApiFormat;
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
      role: body.role,
      api_format: body.api_format ?? 'anthropic',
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

  // Probe a provider — detect format and test connectivity
  app.post('/admin/models/probe', async (c) => {
    const body = await c.req.json<{ base_url: string; api_key?: string }>();
    if (!body.base_url) {
      return c.json({ status: 'error', detected_format: 'unknown', error: 'base_url is required' }, 400);
    }

    const baseUrl = body.base_url.replace(/\/$/, '');
    const apiKey = body.api_key;
    let detectedFormat: ApiFormat | 'unknown' = 'unknown';
    let models: string[] | undefined;
    let testReply: string | undefined;

    // Step 1: Try GET /v1/models (OpenAI convention)
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      const res = await fetch(`${baseUrl}/v1/models`, { headers, signal: AbortSignal.timeout(10_000) });
      if (res.ok) {
        const data = await res.json() as { data?: Array<{ id: string }> };
        if (data.data && Array.isArray(data.data)) {
          models = data.data.map(m => m.id).slice(0, 50);
          detectedFormat = 'openai';
        }
      }
    } catch { /* not available */ }

    // Step 2: Try Anthropic format
    if (detectedFormat === 'unknown' || detectedFormat === 'openai') {
      try {
        const testModel = models?.[0] ?? 'test';
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
        };
        if (apiKey) headers['x-api-key'] = apiKey;
        const res = await fetch(`${baseUrl}/v1/messages`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: testModel,
            max_tokens: 20,
            messages: [{ role: 'user', content: 'Say hi in 3 words.' }],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const data = await res.json() as { content?: Array<{ text?: string }> };
          const text = data.content?.find(b => b.text)?.text;
          if (text) {
            detectedFormat = 'anthropic';
            testReply = text.slice(0, 100);
          }
        }
      } catch { /* not available */ }
    }

    // Step 3: Try OpenAI chat completions format (if still unknown)
    if (detectedFormat === 'unknown') {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
        const testModel = models?.[0] ?? 'test';
        const res = await fetch(`${baseUrl}/v1/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: testModel,
            max_tokens: 20,
            messages: [{ role: 'user', content: 'Say hi in 3 words.' }],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
          const text = data.choices?.[0]?.message?.content;
          if (text) {
            detectedFormat = 'openai';
            testReply = text.slice(0, 100);
          }
        }
      } catch { /* not available */ }
    }

    // If we detected openai via /v1/models but haven't confirmed with a test call, try it
    if (detectedFormat === 'openai' && !testReply && models && models.length > 0) {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
        const res = await fetch(`${baseUrl}/v1/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: models[0],
            max_tokens: 20,
            messages: [{ role: 'user', content: 'Say hi in 3 words.' }],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
          testReply = data.choices?.[0]?.message?.content?.slice(0, 100);
        }
      } catch { /* test call failed, but format detection still valid */ }
    }

    if (detectedFormat === 'unknown') {
      return c.json({
        status: 'error' as const,
        detected_format: 'unknown',
        error: 'Could not detect API format. Check base_url and api_key.',
      });
    }

    return c.json({
      status: 'ok' as const,
      detected_format: detectedFormat,
      models,
      test_reply: testReply,
    });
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

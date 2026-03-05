import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type { AlanConfig } from '../types/actions.js';
import { AlanEngine } from './engine.js';
import type { ProactiveMessageSink } from './engine.js';
import type { ModelEntry } from './routes/models.js';

const tenantContext = new AsyncLocalStorage<string>();

export function runWithTenant<T>(tenantId: string, fn: () => T): T {
  return tenantContext.run(tenantId, fn);
}

export function getCurrentTenantId(): string {
  return tenantContext.getStore() ?? 'default';
}

function sanitizeTenant(raw: string): string {
  const normalized = raw.trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, '-');
  const compact = normalized.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return compact.slice(0, 64) || 'default';
}

function firstHeader(headers: Headers, key: string): string | null {
  const value = headers.get(key);
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  return first || null;
}

function resolveIp(headers: Headers): string | null {
  return (
    firstHeader(headers, 'x-forwarded-for')
    ?? firstHeader(headers, 'x-real-ip')
    ?? firstHeader(headers, 'cf-connecting-ip')
    ?? firstHeader(headers, 'x-client-ip')
  );
}

function hashToken(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 16);
}

export function resolveTenantId(headers: Headers): string {
  const explicitTenant = firstHeader(headers, 'x-alan-tenant-id');
  if (explicitTenant) return sanitizeTenant(explicitTenant);

  const explicitClient = firstHeader(headers, 'x-alan-client-id');
  if (explicitClient) return `client-${sanitizeTenant(explicitClient)}`;

  const ip = resolveIp(headers);
  if (ip) return `ip-${hashToken(ip)}`;

  return 'default';
}

function restoreConfigOverrides(config: AlanConfig): void {
  try {
    const configPath = path.join(config.workspace_path, 'config.json');
    if (!fs.existsSync(configPath)) return;
    const overrides = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
    const cfg = config as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(overrides)) {
      // Skip infrastructure keys that shouldn't be overridden
      if (key === 'port' || key === 'workspace_path' || key === 'agent_id') continue;
      if (key in cfg) {
        cfg[key] = value;
      }
    }
    console.log(`[alan] restored ${Object.keys(overrides).length} config override(s) from config.json`);
  } catch (err) {
    console.warn('[alan] Failed to restore tenant config overrides:', err);
  }
}

function restoreModelRegistry(engine: AlanEngine): void {
  const config = engine.config;
  try {
    const regPath = path.join(config.workspace_path, 'internal', 'models.json');
    if (!fs.existsSync(regPath)) return;
    const reg = JSON.parse(fs.readFileSync(regPath, 'utf-8')) as {
      models: ModelEntry[];
      active: { s1?: string; s2?: string };
    };
    for (const role of ['s1', 's2'] as const) {
      const activeId = reg.active[role];
      if (!activeId) continue;
      const entry = reg.models.find(m => m.id === activeId);
      if (entry) {
        engine.applyModelOverride(role, entry);
      }
    }
  } catch (err) {
    console.warn('[alan] Failed to restore tenant model registry:', err);
  }
}

export class TenantEngineManager {
  private engines = new Map<string, AlanEngine>();

  constructor(
    private readonly baseConfig: AlanConfig,
    private readonly proactiveSink?: ProactiveMessageSink,
  ) {}

  getEngine(tenantId: string): AlanEngine {
    const normalized = sanitizeTenant(tenantId);
    const cached = this.engines.get(normalized);
    if (cached) return cached;

    const workspacePath = path.join(
      this.baseConfig.workspace_path,
      'tenants',
      normalized,
    );
    fs.mkdirSync(workspacePath, { recursive: true });

    const tenantConfig: AlanConfig = {
      ...this.baseConfig,
      workspace_path: workspacePath,
      agent_id: `${this.baseConfig.agent_id}-${normalized}`,
    };
    restoreConfigOverrides(tenantConfig);

    const engine = new AlanEngine(tenantConfig, {
      proactiveSink: this.proactiveSink,
    });
    restoreModelRegistry(engine);
    this.engines.set(normalized, engine);
    console.log(`[alan] tenant "${normalized}" workspace: ${workspacePath}`);
    return engine;
  }

  getEngineProxy(): AlanEngine {
    const manager = this;
    return new Proxy({} as AlanEngine, {
      get(_target, prop) {
        const engine = manager.getEngine(getCurrentTenantId());
        const value = (engine as unknown as Record<PropertyKey, unknown>)[prop];
        if (typeof value === 'function') {
          return (value as (...args: unknown[]) => unknown).bind(engine);
        }
        return value;
      },
    });
  }
}

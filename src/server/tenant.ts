import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type { AlanConfig } from '../types/actions.js';
import { AlanEngine } from './engine.js';
import type { ProactiveMessageSink } from './engine.js';
import {
  applyConfigOverridesToConfig,
  applyModelRegistryToEngine,
  loadConfigOverrides,
  loadModelRegistry,
  opsStoreScopeForConfig,
  readConfigOverridesFromFile,
  readModelRegistryFromFile,
} from './ops-state.js';

const tenantContext = new AsyncLocalStorage<string>();

export function runWithTenant<T>(tenantId: string, fn: () => T): T {
  return tenantContext.run(tenantId, fn);
}

export function getCurrentTenantId(): string {
  return tenantContext.getStore() ?? 'default';
}

function sanitizeTenant(raw: string): string {
  const normalized = raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const compact = normalized.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return compact.slice(0, 32) || 'default';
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
    const overrides = readConfigOverridesFromFile(config.workspace_path);
    if (Object.keys(overrides).length === 0) return;
    applyConfigOverridesToConfig(config, overrides);
    console.log(`[alan] restored ${Object.keys(overrides).length} config override(s) from config.json`);
  } catch (err) {
    console.warn('[alan] Failed to restore tenant config overrides:', err);
  }
}

function restoreModelRegistry(engine: AlanEngine): void {
  try {
    const registry = readModelRegistryFromFile(engine.config.workspace_path);
    applyModelRegistryToEngine(engine, registry);
  } catch (err) {
    console.warn('[alan] Failed to restore tenant model registry:', err);
  }
}

export class TenantEngineManager {
  private engines = new Map<string, AlanEngine>();
  private hydrated = new Set<string>();
  private hydrationInFlight = new Map<string, Promise<void>>();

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

  async ensureTenantHydrated(tenantId: string): Promise<void> {
    const normalized = sanitizeTenant(tenantId);
    if (this.hydrated.has(normalized)) return;

    const pending = this.hydrationInFlight.get(normalized);
    if (pending) {
      await pending;
      return;
    }

    const hydration = (async () => {
      const engine = this.getEngine(normalized);
      const scope = opsStoreScopeForConfig(engine.config);
      const overrides = await loadConfigOverrides(scope);
      applyConfigOverridesToConfig(engine.config, overrides);
      const registry = await loadModelRegistry(scope);
      applyModelRegistryToEngine(engine, registry);
      this.hydrated.add(normalized);
    })().finally(() => {
      this.hydrationInFlight.delete(normalized);
    });

    this.hydrationInFlight.set(normalized, hydration);
    await hydration;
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

  destroyAll(): void {
    for (const engine of this.engines.values()) {
      engine.destroy();
    }
    this.engines.clear();
    this.hydrated.clear();
    this.hydrationInFlight.clear();
  }
}

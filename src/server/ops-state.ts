import fs from 'node:fs';
import path from 'node:path';
import type { AlanConfig } from '../types/actions.js';
import type { AlanEngine } from './engine.js';
import { hasOpsPg, opsQuery, opsQueryOne } from '../storage/pg/ops-pg.js';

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

export interface ModelRegistry {
  models: ModelEntry[];
  active: { s1?: string; s2?: string };
}

interface OpsStoreScope {
  scopeKey: string;
  workspacePath: string;
}

const warnedMessages = new Set<string>();
let ensureOpsTablesPromise: Promise<void> | null = null;
const ENV_AUTHORITATIVE_CONFIG_KEYS = new Set<keyof AlanConfig>([
  'system1_base_url',
  'system2_base_url',
  'system1_model',
  'system2_model',
  's1_api_key',
  's2_api_key',
  'system1_api_format',
  'system2_api_format',
]);

function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedMessages.has(key)) return;
  warnedMessages.add(key);
  console.warn(message, err);
}

function configFilePath(workspacePath: string): string {
  return path.join(workspacePath, 'config.json');
}

function modelRegistryPath(workspacePath: string): string {
  return path.join(workspacePath, 'internal', 'models.json');
}

function normalizeRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function normalizeModelEntry(value: unknown): ModelEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.id !== 'string'
    || typeof obj.label !== 'string'
    || typeof obj.base_url !== 'string'
    || typeof obj.model_id !== 'string'
    || (obj.role !== 's1' && obj.role !== 's2')
    || typeof obj.added_at !== 'string'
  ) {
    return null;
  }
  return {
    id: obj.id,
    label: obj.label,
    base_url: obj.base_url,
    api_key: typeof obj.api_key === 'string' ? obj.api_key : undefined,
    model_id: obj.model_id,
    api_format: obj.api_format === 'anthropic' || obj.api_format === 'openai'
      ? obj.api_format
      : undefined,
    role: obj.role,
    added_at: obj.added_at,
  };
}

function normalizeModelRegistry(value: unknown): ModelRegistry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { models: [], active: {} };
  }
  const obj = value as Record<string, unknown>;
  const models = Array.isArray(obj.models)
    ? obj.models.map(normalizeModelEntry).filter((entry): entry is ModelEntry => !!entry)
    : [];
  const activeRaw = obj.active && typeof obj.active === 'object' && !Array.isArray(obj.active)
    ? obj.active as Record<string, unknown>
    : {};
  const active: ModelRegistry['active'] = {};
  if (typeof activeRaw.s1 === 'string') active.s1 = activeRaw.s1;
  if (typeof activeRaw.s2 === 'string') active.s2 = activeRaw.s2;
  return { models, active };
}

function hasNonEmptyConfig(overrides: Record<string, unknown>): boolean {
  return Object.keys(overrides).length > 0;
}

function hasNonEmptyModelRegistry(registry: ModelRegistry): boolean {
  return registry.models.length > 0 || !!registry.active.s1 || !!registry.active.s2;
}

function filterEnvAuthoritativeConfigKeys(overrides: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(overrides).filter(([key]) => !ENV_AUTHORITATIVE_CONFIG_KEYS.has(key as keyof AlanConfig))
  );
}

export function opsStoreScopeForConfig(config: AlanConfig): OpsStoreScope {
  return {
    scopeKey: config.agent_id,
    workspacePath: config.workspace_path,
  };
}

export function opsStoreScopeForEngine(engine: AlanEngine): OpsStoreScope {
  return opsStoreScopeForConfig(engine.config);
}

export function readConfigOverridesFromFile(workspacePath: string): Record<string, unknown> {
  const fp = configFilePath(workspacePath);
  if (!fs.existsSync(fp)) return {};
  try {
    return filterEnvAuthoritativeConfigKeys(
      normalizeRecord(JSON.parse(fs.readFileSync(fp, 'utf-8')) as unknown)
    );
  } catch {
    return {};
  }
}

export function writeConfigOverridesToFile(workspacePath: string, overrides: Record<string, unknown>): void {
  const fp = configFilePath(workspacePath);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(filterEnvAuthoritativeConfigKeys(overrides), null, 2), 'utf-8');
}

export function readModelRegistryFromFile(workspacePath: string): ModelRegistry {
  const fp = modelRegistryPath(workspacePath);
  if (!fs.existsSync(fp)) return { models: [], active: {} };
  try {
    return normalizeModelRegistry(JSON.parse(fs.readFileSync(fp, 'utf-8')) as unknown);
  } catch {
    return { models: [], active: {} };
  }
}

export function writeModelRegistryToFile(workspacePath: string, registry: ModelRegistry): void {
  const fp = modelRegistryPath(workspacePath);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(registry, null, 2), 'utf-8');
}

async function ensureOpsTables(): Promise<void> {
  if (!hasOpsPg()) return;
  if (!ensureOpsTablesPromise) {
    ensureOpsTablesPromise = (async () => {
      await opsQuery(`
        CREATE TABLE IF NOT EXISTS soulvai2.alan_config_overrides (
          scope_key TEXT PRIMARY KEY,
          workspace_path TEXT NOT NULL,
          config JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    })().catch((err) => {
      ensureOpsTablesPromise = null;
      throw err;
    });
  }
  await ensureOpsTablesPromise;
}

export async function loadConfigOverrides(scope: OpsStoreScope): Promise<Record<string, unknown>> {
  const fallback = readConfigOverridesFromFile(scope.workspacePath);
  if (!hasOpsPg()) return fallback;

  try {
    await ensureOpsTables();
    const row = await opsQueryOne<{ config: unknown }>(
      'SELECT config FROM soulvai2.alan_config_overrides WHERE scope_key = $1',
      [scope.scopeKey],
    );
    if (row?.config) {
      const overrides = filterEnvAuthoritativeConfigKeys(normalizeRecord(row.config));
      writeConfigOverridesToFile(scope.workspacePath, overrides);
      return overrides;
    }
    if (hasNonEmptyConfig(fallback)) {
      await saveConfigOverrides(scope, fallback);
    }
  } catch (err) {
    warnOnce(
      'ops-config-load',
      '[alan] Failed to load config overrides from PG, using file cache:',
      err,
    );
  }

  return fallback;
}

export async function saveConfigOverrides(
  scope: OpsStoreScope,
  overrides: Record<string, unknown>,
): Promise<void> {
  const filteredOverrides = filterEnvAuthoritativeConfigKeys(overrides);
  writeConfigOverridesToFile(scope.workspacePath, filteredOverrides);
  if (!hasOpsPg()) return;

  try {
    await ensureOpsTables();
    await opsQuery(
      `INSERT INTO soulvai2.alan_config_overrides (scope_key, workspace_path, config, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (scope_key)
       DO UPDATE SET workspace_path = EXCLUDED.workspace_path, config = EXCLUDED.config, updated_at = NOW()`,
      [scope.scopeKey, scope.workspacePath, JSON.stringify(filteredOverrides)],
    );
  } catch (err) {
    warnOnce(
      'ops-config-save',
      '[alan] Failed to persist config overrides to PG, file cache remains authoritative for this run:',
      err,
    );
  }
}

export async function loadModelRegistry(_scope: OpsStoreScope): Promise<ModelRegistry> {
  return { models: [], active: {} };
}

export async function saveModelRegistry(
  scope: OpsStoreScope,
  registry: ModelRegistry,
): Promise<void> {
  writeModelRegistryToFile(scope.workspacePath, registry);
}

export function applyConfigOverridesToConfig(
  config: AlanConfig,
  overrides: Record<string, unknown>,
): void {
  const cfg = config as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(overrides)) {
    if (key === 'port' || key === 'workspace_path' || key === 'agent_id') continue;
    if (ENV_AUTHORITATIVE_CONFIG_KEYS.has(key as keyof AlanConfig)) continue;
    if (key in cfg) {
      cfg[key] = value;
    }
  }
}

export function applyModelRegistryToEngine(
  _engine: AlanEngine,
  _registry: ModelRegistry,
): void {
  // Env + restart is authoritative for S1/S2 model selection.
}

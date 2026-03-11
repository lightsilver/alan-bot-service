import fs from 'node:fs';
import path from 'node:path';
import type {
  GoalAuditEntry,
  GoalAuditQuery,
  GoalConfig,
  GoalRuntimeStore,
  GoalSwapResult,
  GoalUserState,
} from '../../goals/runtime.js';
import { GoalRuntimeStore as FileGoalRuntimeStore } from '../../goals/runtime.js';
import {
  normalizeGoalConfig,
  normalizeGoalConfigResult,
} from '../../goals/config-normalize.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

type GoalStateFile = {
  users: Record<string, GoalUserState>;
};

type GoalStoreScope = {
  workspaceKey: string;
  workspacePath: string;
};

let ensureGoalTablesPromise: Promise<void> | null = null;

export function goalConfigPath(workspacePath: string): string {
  return path.join(workspacePath, 'internal', 'goals.json');
}

export function goalStatePath(workspacePath: string): string {
  return path.join(workspacePath, 'internal', 'goals-state.json');
}

function normalizeGoalState(raw: unknown): GoalStateFile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { users: {} };
  }
  const users = (raw as { users?: unknown }).users;
  if (!users || typeof users !== 'object' || Array.isArray(users)) {
    return { users: {} };
  }
  return { users: users as Record<string, GoalUserState> };
}

function readJsonFile<T>(filePath: string, fallback: T, normalize?: (value: unknown) => T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    return normalize ? normalize(parsed) : parsed as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

function hasGoalConfig(config: GoalConfig): boolean {
  return Object.keys(config.goals ?? {}).length > 0
    || typeof config.baseline?.primary_goal_id === 'string'
    || typeof config.baseline?.secondary_goal_id === 'string'
    || typeof config.purchase_window_days === 'number';
}

function hasGoalState(state: GoalStateFile): boolean {
  return Object.keys(state.users).length > 0;
}

async function ensureGoalTables(): Promise<void> {
  if (!ensureGoalTablesPromise) {
    ensureGoalTablesPromise = (async () => {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_goal_config (
          workspace_key TEXT PRIMARY KEY,
          config JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_goal_state (
          workspace_key TEXT PRIMARY KEY,
          state JSONB NOT NULL DEFAULT '{"users":{}}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_goal_user_state (
          workspace_key TEXT NOT NULL,
          user_id TEXT NOT NULL,
          state JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (workspace_key, user_id)
        )
      `);
    })().catch((err) => {
      ensureGoalTablesPromise = null;
      throw err;
    });
  }
  await ensureGoalTablesPromise;
}

export function readGoalConfigFromFile(workspacePath: string): GoalConfig {
  return readJsonFile(goalConfigPath(workspacePath), normalizeGoalConfig({}), normalizeGoalConfig);
}

export function readGoalStateFromFile(workspacePath: string): GoalStateFile {
  return readJsonFile(goalStatePath(workspacePath), { users: {} }, normalizeGoalState);
}

export function writeGoalConfigToFile(workspacePath: string, config: GoalConfig): void {
  writeJsonFile(goalConfigPath(workspacePath), config);
}

export function writeGoalStateToFile(workspacePath: string, state: GoalStateFile): void {
  writeJsonFile(goalStatePath(workspacePath), state);
}

export async function loadGoalConfig(scope: GoalStoreScope): Promise<GoalConfig> {
  const fallback = readGoalConfigFromFile(scope.workspacePath);
  await ensureGoalTables();
  const row = await clawtiQueryOne<{ config: unknown }>(
    'SELECT config FROM clawti.alan_goal_config WHERE workspace_key = $1',
    [scope.workspaceKey],
  );
  if (row?.config) {
    const config = normalizeGoalConfig(row.config);
    writeGoalConfigToFile(scope.workspacePath, config);
    return config;
  }
  if (hasGoalConfig(fallback)) {
    await saveGoalConfig(scope, fallback);
  } else {
    writeGoalConfigToFile(scope.workspacePath, fallback);
  }
  return fallback;
}

export async function saveGoalConfig(scope: GoalStoreScope, config: GoalConfig): Promise<void> {
  const normalized = normalizeGoalConfig(config);
  writeGoalConfigToFile(scope.workspacePath, normalized);
  await ensureGoalTables();
  await clawtiQuery(
    `INSERT INTO clawti.alan_goal_config (workspace_key, config, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (workspace_key)
     DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()`,
    [scope.workspaceKey, JSON.stringify(normalized)],
  );
}

export async function loadGoalState(scope: GoalStoreScope): Promise<GoalStateFile> {
  const fallback = readGoalStateFromFile(scope.workspacePath);
  await ensureGoalTables();
  const userRows = await clawtiQuery<{ user_id: string; state: GoalUserState }>(
    `SELECT user_id, state
     FROM clawti.alan_goal_user_state
     WHERE workspace_key = $1
     ORDER BY user_id ASC`,
    [scope.workspaceKey],
  );
  if (userRows.length > 0) {
    const state: GoalStateFile = {
      users: Object.fromEntries(
        userRows.map((row) => [row.user_id, row.state]),
      ),
    };
    writeGoalStateToFile(scope.workspacePath, state);
    return state;
  }
  const row = await clawtiQueryOne<{ state: unknown }>(
    'SELECT state FROM clawti.alan_goal_state WHERE workspace_key = $1',
    [scope.workspaceKey],
  );
  if (row?.state) {
    const state = normalizeGoalState(row.state);
    await saveGoalState(scope, state);
    return state;
  }
  if (hasGoalState(fallback)) {
    await saveGoalState(scope, fallback);
  } else {
    writeGoalStateToFile(scope.workspacePath, fallback);
  }
  return fallback;
}

export async function saveGoalState(scope: GoalStoreScope, state: GoalStateFile): Promise<void> {
  const normalized = normalizeGoalState(state);
  writeGoalStateToFile(scope.workspacePath, normalized);
  await ensureGoalTables();
  await clawtiQuery(
    'DELETE FROM clawti.alan_goal_user_state WHERE workspace_key = $1',
    [scope.workspaceKey],
  );
  const entries = Object.entries(normalized.users);
  for (const [userId, userState] of entries) {
    await clawtiQuery(
      `INSERT INTO clawti.alan_goal_user_state (workspace_key, user_id, state, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (workspace_key, user_id)
       DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [scope.workspaceKey, userId, JSON.stringify(userState)],
    );
  }
}

export async function hydrateGoalWorkspace(scope: GoalStoreScope): Promise<void> {
  await Promise.all([
    loadGoalConfig(scope),
    loadGoalState(scope),
  ]);
}

export async function flushGoalWorkspace(scope: GoalStoreScope): Promise<void> {
  await Promise.all([
    saveGoalConfig(scope, readGoalConfigFromFile(scope.workspacePath)),
    saveGoalState(scope, readGoalStateFromFile(scope.workspacePath)),
  ]);
}

export async function withPgBackedGoalRuntimeStore<T>(
  scope: GoalStoreScope,
  handler: (store: GoalRuntimeStore) => Promise<T> | T,
): Promise<T> {
  await hydrateGoalWorkspace(scope);
  const store = new FileGoalRuntimeStore(scope.workspacePath);
  try {
    return await handler(store);
  } finally {
    await flushGoalWorkspace(scope);
  }
}

export function validateGoalConfig(raw: unknown): {
  config: GoalConfig;
  warnings: string[];
} {
  return normalizeGoalConfigResult(raw);
}

export type PgGoalRuntimeStoreLike = {
  getUserState: (userId: string) => GoalUserState;
  getUserAudit: (userId: string, query?: GoalAuditQuery) => GoalAuditEntry[];
  setMission: (
    userId: string,
    mission: { primary_goal_id: string; secondary_goal_id?: string },
  ) => GoalUserState;
  clearMission: (userId: string) => GoalUserState;
  swapMissionGoals: (userId: string) => GoalSwapResult;
};

import fs from 'node:fs';
import path from 'node:path';
import type { RuntimeStateStore } from '../../behavior/state/store.js';
import type { RuntimeStateIdentity, RuntimeState } from '../../behavior/state/types.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

interface BehaviorStateScope {
  workspaceKey: string;
  workspacePath: string;
}

interface PersistedBehaviorStateRow {
  state: unknown;
}

const warnedMessages = new Set<string>();
let ensureBehaviorTablesPromise: Promise<void> | null = null;

function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedMessages.has(key)) return;
  warnedMessages.add(key);
  console.warn(message, err);
}

function runtimeStateFilePath(workspacePath: string, userId: string): string {
  return path.join(
    workspacePath,
    'internal',
    'runtime-state',
    `${encodeURIComponent(userId)}.json`,
  );
}

function normalizeRuntimeState(value: unknown): RuntimeState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const state = value as Record<string, unknown>;
  const identity = state.identity;
  const temporalContext = state.temporal_context;
  const relationshipProfile = state.relationship_profile;
  const personalityProfile = state.personality_profile;
  const goalStack = state.goal_stack;
  const currentEmotionState = state.current_emotion_state;
  if (
    state.schema_version !== 1
    || !identity || typeof identity !== 'object' || Array.isArray(identity)
    || typeof (identity as Record<string, unknown>).tenant_id !== 'string'
    || typeof (identity as Record<string, unknown>).character_id !== 'string'
    || typeof (identity as Record<string, unknown>).user_id !== 'string'
    || typeof (identity as Record<string, unknown>).session_id !== 'string'
    || typeof (identity as Record<string, unknown>).domain_profile !== 'string'
    || !temporalContext || typeof temporalContext !== 'object' || Array.isArray(temporalContext)
    || !relationshipProfile || typeof relationshipProfile !== 'object' || Array.isArray(relationshipProfile)
    || !personalityProfile || typeof personalityProfile !== 'object' || Array.isArray(personalityProfile)
    || !goalStack || typeof goalStack !== 'object' || Array.isArray(goalStack)
    || !currentEmotionState || typeof currentEmotionState !== 'object' || Array.isArray(currentEmotionState)
  ) {
    return null;
  }
  return state as unknown as RuntimeState;
}

function mergeIdentity(
  state: RuntimeState,
  identity: Pick<
    RuntimeStateIdentity,
    'tenant_id' | 'character_id' | 'user_id'
  > & Partial<Pick<RuntimeStateIdentity, 'session_id' | 'domain_profile'>>,
): RuntimeState {
  return {
    ...structuredClone(state),
    identity: {
      ...structuredClone(state.identity),
      tenant_id: identity.tenant_id,
      character_id: identity.character_id,
      user_id: identity.user_id,
      session_id: identity.session_id ?? state.identity.session_id,
      domain_profile: identity.domain_profile ?? state.identity.domain_profile,
    },
  };
}

function readRuntimeStateFromFile(scope: BehaviorStateScope, userId: string): RuntimeState | null {
  const fp = runtimeStateFilePath(scope.workspacePath, userId);
  if (!fs.existsSync(fp)) return null;
  try {
    return normalizeRuntimeState(
      JSON.parse(fs.readFileSync(fp, 'utf-8')) as unknown,
    );
  } catch {
    return null;
  }
}

function writeRuntimeStateToFile(scope: BehaviorStateScope, state: RuntimeState): void {
  const fp = runtimeStateFilePath(scope.workspacePath, state.identity.user_id);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(state, null, 2), 'utf-8');
}

async function ensureBehaviorTables(): Promise<void> {
  if (!ensureBehaviorTablesPromise) {
    ensureBehaviorTablesPromise = (async () => {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state (
          workspace_key TEXT NOT NULL,
          user_id TEXT NOT NULL,
          state JSONB NOT NULL,
          schema_version INT NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (workspace_key, user_id)
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_alan_behavior_state_updated_at
        ON clawti.alan_behavior_state (updated_at DESC)
      `);
    })().catch((err) => {
      ensureBehaviorTablesPromise = null;
      throw err;
    });
  }
  await ensureBehaviorTablesPromise;
}

async function loadPersistedRuntimeState(
  scope: BehaviorStateScope,
  userId: string,
): Promise<RuntimeState | null> {
  const row = await clawtiQueryOne<PersistedBehaviorStateRow>(
    `SELECT state
     FROM clawti.alan_behavior_state
     WHERE workspace_key = $1 AND user_id = $2`,
    [scope.workspaceKey, userId],
  );
  return normalizeRuntimeState(row?.state);
}

async function persistRuntimeState(
  scope: BehaviorStateScope,
  state: RuntimeState,
): Promise<void> {
  await clawtiQuery(
    `INSERT INTO clawti.alan_behavior_state (
       workspace_key, user_id, state, schema_version, updated_at
     ) VALUES ($1, $2, $3::jsonb, $4, NOW())
     ON CONFLICT (workspace_key, user_id)
     DO UPDATE SET
       state = EXCLUDED.state,
       schema_version = EXCLUDED.schema_version,
       updated_at = NOW()`,
    [
      scope.workspaceKey,
      state.identity.user_id,
      JSON.stringify(state),
      state.schema_version,
    ],
  );
}

export function createPgBackedRuntimeStateStore(input: {
  workspaceKey: string;
  workspacePath: string;
  bootstrap: (identity: RuntimeStateIdentity) => Promise<RuntimeState> | RuntimeState;
}): RuntimeStateStore {
  const scope: BehaviorStateScope = {
    workspaceKey: input.workspaceKey,
    workspacePath: input.workspacePath,
  };
  const cachedStates = new Map<string, RuntimeState>();

  return {
    async getOrCreateState(identity) {
      const existing = await this.loadState(identity);
      if (existing) {
        return mergeIdentity(existing, identity);
      }

      const bootstrapped = await input.bootstrap(identity);
      await this.saveState(bootstrapped);
      return mergeIdentity(bootstrapped, identity);
    },

    async loadState(identity) {
      const cached = cachedStates.get(identity.user_id);
      if (cached) {
        return mergeIdentity(cached, identity);
      }

      const fileFallback = readRuntimeStateFromFile(scope, identity.user_id);
      try {
        await ensureBehaviorTables();
        const persisted = await loadPersistedRuntimeState(scope, identity.user_id);
        if (persisted) {
          cachedStates.set(identity.user_id, structuredClone(persisted));
          writeRuntimeStateToFile(scope, persisted);
          return mergeIdentity(persisted, identity);
        }
        if (fileFallback) {
          cachedStates.set(identity.user_id, structuredClone(fileFallback));
          await persistRuntimeState(scope, fileFallback);
          return mergeIdentity(fileFallback, identity);
        }
      } catch (err) {
        warnOnce(
          `behavior-state-load:${scope.workspaceKey}`,
          '[clawti] Failed to load runtime state from PG, using workspace cache when present:',
          err,
        );
      }

      if (fileFallback) {
        cachedStates.set(identity.user_id, structuredClone(fileFallback));
        return mergeIdentity(fileFallback, identity);
      }

      return null;
    },

    async saveState(state) {
      const normalized = structuredClone(state);
      cachedStates.set(normalized.identity.user_id, normalized);
      writeRuntimeStateToFile(scope, normalized);
      try {
        await ensureBehaviorTables();
        await persistRuntimeState(scope, normalized);
      } catch (err) {
        warnOnce(
          `behavior-state-save:${scope.workspaceKey}`,
          '[clawti] Failed to persist runtime state to PG, workspace cache remains authoritative for this run:',
          err,
        );
      }
    },
  };
}

export function resetBehaviorStatePgForTest(): void {
  warnedMessages.clear();
  ensureBehaviorTablesPromise = null;
}

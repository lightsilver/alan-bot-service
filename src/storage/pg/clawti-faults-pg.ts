import {
  DEFAULT_FAULTS,
  normalizeFaultInjectionState,
  type FaultInjectionState,
} from '../faults.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

type FaultRow = {
  state: unknown;
};

type FaultScope = {
  workspaceKey: string;
  userId: string | null;
};

let schemaEnsured = false;

function resolveFaultScope(rawWorkspaceKey: string): FaultScope {
  const marker = '::user:';
  const index = rawWorkspaceKey.indexOf(marker);
  if (index === -1) {
    return {
      workspaceKey: rawWorkspaceKey,
      userId: null,
    };
  }
  return {
    workspaceKey: rawWorkspaceKey.slice(0, index),
    userId: decodeURIComponent(rawWorkspaceKey.slice(index + marker.length)) || null,
  };
}

function parseStoredState(raw: unknown): Partial<FaultInjectionState> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return parseStoredState(JSON.parse(raw) as unknown);
    } catch {
      return {};
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as Partial<FaultInjectionState>;
}

async function ensureFaultTables(): Promise<void> {
  if (schemaEnsured) return;
  await clawtiQuery(`
    CREATE TABLE IF NOT EXISTS clawti.alan_fault_injection_state (
      workspace_key TEXT PRIMARY KEY,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await clawtiQuery(`
    CREATE TABLE IF NOT EXISTS clawti.alan_private_fault_state (
      workspace_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (workspace_key, user_id)
    )
  `);
  schemaEnsured = true;
}

export class ClawtiFaultInjectionPgStore {
  private state: FaultInjectionState = { ...DEFAULT_FAULTS };

  constructor(private readonly workspaceKey: string) {}

  prime(next: FaultInjectionState): void {
    this.state = normalizeFaultInjectionState(next);
  }

  get(): FaultInjectionState {
    return { ...this.state };
  }

  async preload(): Promise<FaultInjectionState> {
    await ensureFaultTables();
    const scope = resolveFaultScope(this.workspaceKey);
    const row = scope.userId
      ? await clawtiQueryOne<FaultRow>(
        `SELECT state
         FROM clawti.alan_private_fault_state
         WHERE workspace_key = $1 AND user_id = $2`,
        [scope.workspaceKey, scope.userId],
      )
      : await clawtiQueryOne<FaultRow>(
        `SELECT state
         FROM clawti.alan_fault_injection_state
         WHERE workspace_key = $1`,
        [scope.workspaceKey],
      );
    this.state = row
      ? normalizeFaultInjectionState(parseStoredState(row.state))
      : { ...DEFAULT_FAULTS };
    return this.get();
  }

  async replace(next: FaultInjectionState): Promise<FaultInjectionState> {
    await ensureFaultTables();
    const scope = resolveFaultScope(this.workspaceKey);
    this.state = normalizeFaultInjectionState(next);
    if (scope.userId) {
      await clawtiQuery(
        `INSERT INTO clawti.alan_private_fault_state (
           workspace_key,
           user_id,
           state,
           updated_at
         )
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (workspace_key, user_id) DO UPDATE
         SET state = EXCLUDED.state,
             updated_at = NOW()`,
        [scope.workspaceKey, scope.userId, JSON.stringify(this.state)],
      );
    } else {
      await clawtiQuery(
        `INSERT INTO clawti.alan_fault_injection_state (
           workspace_key,
           state,
           updated_at
         )
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (workspace_key) DO UPDATE
         SET state = EXCLUDED.state,
             updated_at = NOW()`,
        [scope.workspaceKey, JSON.stringify(this.state)],
      );
    }
    return this.get();
  }

  async set(partial: Partial<FaultInjectionState>): Promise<FaultInjectionState> {
    return this.replace({
      ...this.state,
      ...partial,
    });
  }

  async reset(): Promise<FaultInjectionState> {
    return this.replace({ ...DEFAULT_FAULTS });
  }
}

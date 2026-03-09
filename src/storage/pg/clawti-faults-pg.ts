import {
  DEFAULT_FAULTS,
  normalizeFaultInjectionState,
  type FaultInjectionState,
} from '../faults.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

type FaultRow = {
  state: unknown;
};

let schemaEnsured = false;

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

async function ensureFaultTable(): Promise<void> {
  if (schemaEnsured) return;
  await clawtiQuery(`
    CREATE TABLE IF NOT EXISTS clawti.alan_fault_injection_state (
      workspace_key TEXT PRIMARY KEY,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
    await ensureFaultTable();
    const row = await clawtiQueryOne<FaultRow>(
      `SELECT state
       FROM clawti.alan_fault_injection_state
       WHERE workspace_key = $1`,
      [this.workspaceKey],
    );
    this.state = row
      ? normalizeFaultInjectionState(parseStoredState(row.state))
      : { ...DEFAULT_FAULTS };
    return this.get();
  }

  async replace(next: FaultInjectionState): Promise<FaultInjectionState> {
    await ensureFaultTable();
    this.state = normalizeFaultInjectionState(next);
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
      [this.workspaceKey, JSON.stringify(this.state)],
    );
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

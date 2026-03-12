import { beforeEach, vi } from 'vitest';
import {
  definePublicLifeStoreConformanceSuite,
} from '../../../public-life/__tests__/conformance-fixtures.js';

type Row = Record<string, unknown>;

const offers = new Map<string, Row>();
const dispatches = new Map<string, Row>();
const placements = new Map<string, Row>();
const hooks = new Map<string, Row>();

function sortByCreatedAt<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function rowsForScope<T extends Row>(
  store: Map<string, Row>,
  workspaceKey: string,
  characterId: string,
  userId: string,
): T[] {
  return [...store.values()].filter(
    (row) => row.workspace_key === workspaceKey
      && row.character_id === characterId
      && row.user_id === userId,
  ) as T[];
}

async function handleQuery(
  text: string,
  params: unknown[] = [],
): Promise<Row[]> {
  const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();

  if (sql.startsWith('create table') || sql.startsWith('create index')) {
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_offers')) {
    offers.set(String(params[0] ?? ''), {
      offer_id: String(params[0] ?? ''),
      workspace_key: String(params[1] ?? ''),
      character_id: String(params[2] ?? ''),
      user_id: String(params[3] ?? ''),
      offer_type: params[4],
      status: params[5],
      created_at: String(params[6] ?? ''),
      expires_at: String(params[7] ?? ''),
      dispatch_intent: String(params[8] ?? ''),
      intent_summary: String(params[9] ?? ''),
      candidate_hubs: JSON.parse(String(params[10] ?? '[]')) as unknown,
      tone_profile: params[11],
      user_visible_pitch: String(params[12] ?? ''),
      shadow_ref: params[13],
      public_identity_handle: params[14],
    });
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_dispatch_instances')) {
    dispatches.set(String(params[0] ?? ''), {
      dispatch_instance_id: String(params[0] ?? ''),
      workspace_key: String(params[1] ?? ''),
      character_id: String(params[2] ?? ''),
      user_id: String(params[3] ?? ''),
      source_offer_id: String(params[4] ?? ''),
      dispatch_type: params[5],
      status: params[6],
      created_at: String(params[7] ?? ''),
      started_at: params[8],
      completed_at: params[9],
      dispatch_intent: String(params[10] ?? ''),
      intent_summary: String(params[11] ?? ''),
      candidate_hubs: JSON.parse(String(params[12] ?? '[]')) as unknown,
      selected_hub: params[13],
      public_shadow_id: params[14],
      outcome_level: params[15],
      primary_outcome_id: params[16],
      created_from: params[17],
    });
    return [];
  }

  if (sql.startsWith('select workspace_key, character_id, user_id from clawti.public_life_dispatch_instances')) {
    const row = dispatches.get(String(params[0] ?? ''));
    return row ? [row] : [];
  }

  if (sql.startsWith('insert into clawti.public_life_plaza_placements')) {
    placements.set(String(params[0] ?? ''), {
      placement_id: String(params[0] ?? ''),
      dispatch_instance_id: String(params[1] ?? ''),
      workspace_key: String(params[2] ?? ''),
      character_id: String(params[3] ?? ''),
      user_id: String(params[4] ?? ''),
      plaza_id: String(params[5] ?? ''),
      visibility_state: params[6],
    });
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_retelling_hooks')) {
    hooks.set(String(params[0] ?? ''), {
      hook_id: String(params[0] ?? ''),
      dispatch_instance_id: String(params[1] ?? ''),
      workspace_key: String(params[2] ?? ''),
      character_id: String(params[3] ?? ''),
      user_id: String(params[4] ?? ''),
      created_at: String(params[5] ?? ''),
      source_type: params[6],
      event_anchor_summary: String(params[7] ?? ''),
      tellable_summary: String(params[8] ?? ''),
      retelling_pressure: params[9],
      consumed: Boolean(params[10]),
    });
    return [];
  }

  if (sql.startsWith('update clawti.public_life_retelling_hooks')) {
    const hookId = String(params[0] ?? '');
    const existing = hooks.get(hookId);
    if (existing) {
      hooks.set(hookId, { ...existing, consumed: true });
    }
    return [];
  }

  if (sql.includes('from clawti.public_life_offers')) {
    return sortByCreatedAt(
      rowsForScope(offers, String(params[0] ?? ''), String(params[1] ?? ''), String(params[2] ?? ''))
        .map((row) => structuredClone(row) as Row & { created_at: string }),
    );
  }

  if (sql.includes('from clawti.public_life_dispatch_instances')) {
    return sortByCreatedAt(
      rowsForScope(dispatches, String(params[0] ?? ''), String(params[1] ?? ''), String(params[2] ?? ''))
        .map((row) => structuredClone(row) as Row & { created_at: string }),
    );
  }

  if (sql.includes('from clawti.public_life_plaza_placements')) {
    return rowsForScope(placements, String(params[0] ?? ''), String(params[1] ?? ''), String(params[2] ?? ''))
      .map((row) => ({
        placement_id: row.placement_id,
        dispatch_instance_id: row.dispatch_instance_id,
        plaza_id: row.plaza_id,
        visibility_state: row.visibility_state,
      }))
      .sort((a, b) => String(a.placement_id).localeCompare(String(b.placement_id)));
  }

  if (sql.includes('from clawti.public_life_retelling_hooks')) {
    const pendingOnly = sql.includes('consumed = false');
    return sortByCreatedAt(
      rowsForScope(hooks, String(params[0] ?? ''), String(params[1] ?? ''), String(params[2] ?? ''))
        .filter((row) => !pendingOnly || row.consumed === false)
        .map((row) => structuredClone(row) as Row & { created_at: string }),
    );
  }

  throw new Error(`Unhandled query in public-life PG conformance test: ${text}`);
}

const clawtiQueryMock = vi.fn(async (text: string, params?: unknown[]) => handleQuery(text, params));
const clawtiQueryOneMock = vi.fn(async (text: string, params?: unknown[]) => {
  const rows = await handleQuery(text, params);
  return rows[0] ?? null;
});

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args as Parameters<typeof clawtiQueryMock>),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args as Parameters<typeof clawtiQueryOneMock>),
}));

import {
  createPgPublicLifeStore,
  resetPublicLifePgStoreForTest,
} from '../public-life-pg-store.js';

beforeEach(() => {
  offers.clear();
  dispatches.clear();
  placements.clear();
  hooks.clear();
  clawtiQueryMock.mockClear();
  clawtiQueryOneMock.mockClear();
  resetPublicLifePgStoreForTest();
});

definePublicLifeStoreConformanceSuite(
  'pg public-life store conformance',
  () => ({
    createStore(scope) {
      return createPgPublicLifeStore({
        workspaceKey: scope === 'primary' ? 'ws-primary' : 'ws-secondary',
      });
    },
  }),
);

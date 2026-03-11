import { describe, expect, it } from 'vitest';
import {
  parseSyntheticPrivateScope,
  planSyntheticScopeRows,
  buildPrivateStateVerificationReport,
  normalizeJsonbBackfillValue,
  selectCollectiveSnapshotSeedWorkspaces,
} from '../private-state-cutover';

describe('soulvai2 private state backfill tooling', () => {
  it('parses synthetic scope keys into workspace_key and user_id', () => {
    expect(parseSyntheticPrivateScope('ws-1::user:user-a')).toEqual({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });
    expect(parseSyntheticPrivateScope('ws-1::user:user%2Fb')).toEqual({
      workspace_key: 'ws-1',
      user_id: 'user/b',
    });
  });

  it('treats malformed encoded user ids as skipped rows instead of throwing', () => {
    expect(parseSyntheticPrivateScope('ws-1::user:%E0%A4%A')).toBeNull();

    const plan = planSyntheticScopeRows([
      { workspace_key: 'ws-1::user:%E0%A4%A', id: 1 },
    ]);

    expect(plan.parsed).toEqual([]);
    expect(plan.skipped).toEqual([
      { workspace_key: 'ws-1::user:%E0%A4%A', id: 1 },
    ]);
  });

  it('skips legacy shared rows that cannot be safely assigned to one user', () => {
    const plan = planSyntheticScopeRows([
      { workspace_key: 'ws-1::user:user-a', id: 1 },
      { workspace_key: 'ws-legacy-shared', id: 2 },
    ]);

    expect(plan.parsed).toEqual([
      {
        workspace_key: 'ws-1',
        user_id: 'user-a',
        id: 1,
      },
    ]);
    expect(plan.skipped).toEqual([
      {
        workspace_key: 'ws-legacy-shared',
        id: 2,
      },
    ]);
  });

  it('reports private-table counts and collective snapshot availability', () => {
    expect(buildPrivateStateVerificationReport({
      tableCounts: {
        alan_private_memory_facts: 12,
        alan_private_memory_episodes: 4,
        alan_private_memory_affective_traces: 3,
        alan_private_memory_commitments: 2,
        alan_private_fault_state: 8,
        alan_goal_user_state: 5,
        alan_proactive_user_runtime: 5,
        alan_proactive_user_messages: 7,
      },
      collectiveSnapshotCount: 2,
    })).toEqual({
      tableCounts: {
        alan_private_memory_facts: 12,
        alan_private_memory_episodes: 4,
        alan_private_memory_affective_traces: 3,
        alan_private_memory_commitments: 2,
        alan_private_fault_state: 8,
        alan_goal_user_state: 5,
        alan_proactive_user_runtime: 5,
        alan_proactive_user_messages: 7,
      },
      collectiveSnapshotCount: 2,
      collectiveSnapshotAvailable: true,
    });
  });

  it('dedupes and filters workspace keys for collective snapshot seeding', () => {
    expect(selectCollectiveSnapshotSeedWorkspaces([
      { workspace_key: 'ws-1' },
      { workspace_key: ' ws-2 ' },
      { workspace_key: 'ws-1' },
      { workspace_key: '' },
      { workspace_key: null },
      { workspace_key: undefined },
    ])).toEqual(['ws-1', 'ws-2']);
  });

  it('stringifies object-like values before writing back into jsonb columns', () => {
    expect(normalizeJsonbBackfillValue(['conversation'])).toBe('["conversation"]');
    expect(normalizeJsonbBackfillValue({ mood: 'calm' })).toBe('{"mood":"calm"}');
    expect(normalizeJsonbBackfillValue('plain-text')).toBe('plain-text');
    expect(normalizeJsonbBackfillValue(null)).toBeNull();
  });
});

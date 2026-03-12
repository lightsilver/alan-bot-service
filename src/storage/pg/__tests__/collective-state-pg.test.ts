import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import {
  appendCollectiveEvent,
  loadCollectiveSnapshot,
  saveCollectiveSnapshot,
} from '../collective-state-pg.js';

describe('collective-state-pg', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('appends collective events without leaking private raw content', async () => {
    await appendCollectiveEvent({
      workspace_key: 'ws-1',
      actor_user_id: 'user-a',
      event_type: 'chat_turn_summary',
      visibility: 'workspace',
      payload: {
        content: 'raw private chat',
        raw_content: 'raw private chat',
        private_text: 'raw private chat',
        safe_summary: 'user expressed excitement',
      },
    });

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_collective_event_log'),
      ),
    ).toBe(true);

    const insertCall = clawtiQueryMock.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO clawti.alan_collective_event_log'),
    );
    const persistedPayload = JSON.parse(String(insertCall?.[1]?.[5] ?? '{}')) as Record<string, unknown>;

    expect(persistedPayload.safe_summary).toBe('user expressed excitement');
    expect(persistedPayload.content).toBeUndefined();
    expect(persistedPayload.raw_content).toBeUndefined();
    expect(persistedPayload.private_text).toBeUndefined();
  });

  it('loads collective snapshot by workspace key', async () => {
    clawtiQueryOneMock.mockResolvedValue({
      snapshot: {
        shared_milestones: ['first_call'],
      },
      version: 3,
      updated_at: '2026-03-11T04:00:00.000Z',
    });

    const snapshot = await loadCollectiveSnapshot('ws-1');

    expect(snapshot).toEqual({
      snapshot: {
        shared_milestones: ['first_call'],
      },
      version: 3,
      updated_at: '2026-03-11T04:00:00.000Z',
    });
    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_collective_snapshot')
        && Array.isArray(call[1])
        && call[1][0] === 'ws-1',
      ),
    ).toBe(true);
  });

  it('saves collective snapshots by workspace key', async () => {
    await saveCollectiveSnapshot({
      workspace_key: 'ws-1',
      snapshot: {
        public_presence_summary: 'active',
      },
      version: 2,
    });

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_collective_snapshot'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][2] === 2,
      ),
    ).toBe(true);
  });
});

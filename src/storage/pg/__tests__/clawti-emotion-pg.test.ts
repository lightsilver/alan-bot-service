import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { ClawtiEmotionStatePgStoreAsync } from '../clawti-emotion-pg.js';

describe('clawti-emotion-pg', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('uses the private emotion table for user-scoped runtime keys', async () => {
    const store = new ClawtiEmotionStatePgStoreAsync();

    await store.preload('ws-1::user:user-a');
    await store.flush('ws-1::user:user-a', {
      current: { joy: 0.5 },
      baseline: { joy: 0.5 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      memory_pools: { attachment_pool: 0, stress_pool: 0 },
      custom_state: {},
      last_interaction: '2026-03-11T00:00:00.000Z',
      session_start: '2026-03-11T00:00:00.000Z',
    } as any);

    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_private_emotion'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_emotion'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion'),
      ),
    ).toBe(false);
  });
});

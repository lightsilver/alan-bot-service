import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { ClawtiFaultInjectionPgStore } from '../clawti-faults-pg.js';

describe('clawti-faults-pg', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('defaults to the empty fault state when no row exists', async () => {
    const store = new ClawtiFaultInjectionPgStore('ws-1');
    const state = await store.preload();

    expect(state).toEqual({
      enabled: false,
      force_s1_degraded: false,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 0,
      force_decision: null,
      force_reply_text: null,
    });
  });

  it('normalizes stored rows and persists patched state back to PG', async () => {
    clawtiQueryOneMock.mockResolvedValueOnce({
      state: {
        enabled: true,
        force_s1_degraded: true,
        extra_latency_ms: 20_000,
        force_reply_text: '  canned  ',
      },
    });

    const store = new ClawtiFaultInjectionPgStore('ws-1');
    await store.preload();
    const next = await store.set({
      force_s2_degraded: true,
      force_decision: 'reply',
    });

    expect(next).toEqual({
      enabled: true,
      force_s1_degraded: true,
      force_s2_degraded: true,
      disable_wi: false,
      extra_latency_ms: 15000,
      force_decision: 'reply',
      force_reply_text: 'canned',
    });
    expect(
      clawtiQueryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO clawti.alan_fault_injection_state')),
    ).toBe(true);
  });

  it('parses JSON string rows and resets to defaults', async () => {
    clawtiQueryOneMock.mockResolvedValueOnce({
      state: JSON.stringify({
        enabled: true,
        disable_wi: true,
      }),
    });

    const store = new ClawtiFaultInjectionPgStore('ws-1');
    await store.preload();
    const next = await store.reset();

    expect(next.enabled).toBe(false);
    expect(next.disable_wi).toBe(false);
    expect(next.force_reply_text).toBeNull();
  });
});
